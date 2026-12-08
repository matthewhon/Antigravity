import { GoogleGenAI, Type } from '@google/genai';
import { getDb, getStorage } from './firebase';

async function getGeminiClient(): Promise<GoogleGenAI> {
  let apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
  try {
    const snap = await getDb().doc('system/settings').get();
    const data = snap.data() || {};
    if (data.geminiApiKey) {
      apiKey = data.geminiApiKey.trim();
    }
  } catch (err) {
    console.warn('[PhotoSearch] Failed to read system/settings for API key:', err);
  }
  if (!apiKey) {
    throw new Error('Gemini API key is not configured.');
  }
  return new GoogleGenAI({ apiKey });
}

async function embedText(ai: GoogleGenAI, text: string): Promise<number[]> {
  const models = ['gemini-embedding-001', 'text-embedding-004'];
  let lastErr: any;
  for (const model of models) {
    try {
      const resp: any = await ai.models.embedContent({
        model,
        contents: text,
      });
      const values = resp?.embeddings?.[0]?.values || resp?.embedding?.values;
      if (Array.isArray(values) && values.length > 0) {
        return values;
      }
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('Failed to generate embedding.');
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

/**
 * Analyzes a single photo with Gemini Vision, stores aiDescription + aiTags
 * on tenantFiles/{fileId}, and saves the semantic vector in photoSearchIndex/{fileId}.
 */
export async function indexPhotoById(fileId: string, churchId: string): Promise<{
  aiDescription: string;
  aiTags: string[];
}> {
  const db = getDb();
  const fileRef = db.collection('tenantFiles').doc(fileId);
  const fileSnap = await fileRef.get();
  if (!fileSnap.exists) {
    throw new Error('File not found.');
  }
  const fileData = fileSnap.data()!;
  if (fileData.churchId !== churchId) {
    throw new Error('Forbidden: file does not belong to church.');
  }
  if (!String(fileData.mimeType || '').startsWith('image/')) {
    throw new Error('Only image files can be visually indexed.');
  }

  // Fetch thumbnail if available (much faster/smaller), else original
  const gcsPath = fileData.thumbnailGcsPath || fileData.gcsPath;
  const mimeType = fileData.thumbnailGcsPath ? 'image/jpeg' : (fileData.mimeType || 'image/jpeg');
  const [imageBuffer] = await getStorage().bucket().file(gcsPath).download();

  // Fetch album title if linked
  let albumTitle = '';
  if (fileData.albumId) {
    try {
      const albumSnap = await db.collection('photoAlbums').doc(fileData.albumId).get();
      albumTitle = albumSnap.data()?.title || '';
    } catch {
      // ignore
    }
  }

  const ai = await getGeminiClient();

  const visionResponse = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: [
      {
        inlineData: {
          mimeType,
          data: imageBuffer.toString('base64'),
        },
      },
      {
        text: `Describe this church/community photo for visual search. Focus on what is happening, who is pictured (e.g., pastor, worship band, congregation, kids, youth, volunteers, families), setting (sanctuary, stage, lobby, outdoors, baptistry, fellowship hall), church moments (baptism, worship night, preaching, communion, prayer, greeting, potluck, outreach, VBS, Easter, Christmas), and mood. Return JSON with "description" (1-2 clear sentences) and "tags" (8-15 short lowercase search keywords).`,
      },
    ],
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          description: { type: Type.STRING },
          tags: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ['description', 'tags'],
      },
    },
  });

  let aiDescription = '';
  let aiTags: string[] = [];
  try {
    const parsed = JSON.parse(visionResponse.text || '{}');
    aiDescription = String(parsed.description || '').trim();
    aiTags = Array.isArray(parsed.tags)
      ? parsed.tags.map((t: any) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 20)
      : [];
  } catch {
    aiDescription = (visionResponse.text || '').trim().slice(0, 300);
  }

  const combinedText = [
    aiDescription,
    aiTags.join(', '),
    Array.isArray(fileData.tags) ? fileData.tags.join(', ') : '',
    fileData.caption || '',
    albumTitle,
    fileData.eventName || '',
    fileData.originalName || '',
  ]
    .filter(Boolean)
    .join(' | ');

  let embedding: number[] = [];
  try {
    embedding = await embedText(ai, combinedText);
  } catch (embedErr) {
    console.warn('[PhotoSearch] Embedding generation failed (keyword search still works):', embedErr);
  }

  const now = Date.now();
  await fileRef.set(
    {
      aiDescription,
      aiTags,
      aiIndexedAt: now,
    },
    { merge: true }
  );

  if (embedding.length > 0) {
    await db.collection('photoSearchIndex').doc(fileId).set({
      fileId,
      churchId,
      embedding,
      updatedAt: now,
    });
  }

  return { aiDescription, aiTags };
}

/**
 * POST /api/files/index-photo
 * Body: { churchId, fileId }
 */
export const handleIndexPhoto = async (req: any, res: any) => {
  try {
    const { churchId, fileId } = req.body || {};
    if (!churchId || !fileId) {
      return res.status(400).json({ error: 'Missing churchId or fileId.' });
    }
    const result = await indexPhotoById(String(fileId), String(churchId));
    return res.json({ success: true, ...result });
  } catch (err: any) {
    console.error('[PhotoSearch] handleIndexPhoto error:', err);
    return res.status(500).json({ error: err?.message || 'Failed to index photo.' });
  }
};

/**
 * POST /api/files/index-backfill
 * Body: { churchId, limit?: number }
 * Indexes unindexed images for a church (up to limit, default 25 per call).
 */
export const handleBackfillPhotoIndex = async (req: any, res: any) => {
  try {
    const { churchId, limit = 25 } = req.body || {};
    if (!churchId) {
      return res.status(400).json({ error: 'Missing churchId.' });
    }
    const maxBatch = Math.min(Math.max(Number(limit) || 25, 1), 50);

    const db = getDb();
    const filesSnap = await db.collection('tenantFiles').where('churchId', '==', churchId).get();
    const unindexed = filesSnap.docs
      .map(d => d.data())
      .filter((f: any) =>
        String(f.mimeType || '').startsWith('image/') &&
        (!f.approvalStatus || f.approvalStatus === 'approved') &&
        !f.aiIndexedAt
      )
      .slice(0, maxBatch);

    let indexed = 0;
    let failed = 0;
    for (const file of unindexed) {
      try {
        await indexPhotoById(file.id, churchId);
        indexed++;
      } catch (e) {
        console.warn(`[PhotoSearch] Backfill failed for ${file.id}:`, e);
        failed++;
      }
    }

    const totalRemaining = filesSnap.docs.filter((d) => {
      const f = d.data();
      return String(f.mimeType || '').startsWith('image/') &&
        (!f.approvalStatus || f.approvalStatus === 'approved') &&
        !f.aiIndexedAt;
    }).length - indexed;

    return res.json({
      success: true,
      indexed,
      failed,
      remaining: Math.max(0, totalRemaining),
    });
  } catch (err: any) {
    console.error('[PhotoSearch] handleBackfillPhotoIndex error:', err);
    return res.status(500).json({ error: err?.message || 'Failed to backfill photo index.' });
  }
};

/**
 * POST /api/files/search
 * Body: { churchId, query, albumId?, weekendKey?, eventId?, tags?: string[], limit?: number }
 * Hybrid semantic (Gemini embeddings) + keyword search across all church photos.
 */
export const handleSearchPhotos = async (req: any, res: any) => {
  try {
    const { churchId, query, albumId, weekendKey, eventId, tags, limit = 60 } = req.body || {};
    if (!churchId) {
      return res.status(400).json({ error: 'Missing churchId.' });
    }
    const qText = String(query || '').trim();
    if (!qText) {
      return res.json({ results: [] });
    }

    const db = getDb();
    const [filesSnap, indexSnap, albumsSnap] = await Promise.all([
      db.collection('tenantFiles').where('churchId', '==', churchId).get(),
      db.collection('photoSearchIndex').where('churchId', '==', churchId).get(),
      db.collection('photoAlbums').where('churchId', '==', churchId).get(),
    ]);

    const albumTitleMap = new Map<string, string>();
    albumsSnap.docs.forEach(d => {
      const a = d.data();
      albumTitleMap.set(d.id, a.title || '');
    });

    const embeddingMap = new Map<string, number[]>();
    indexSnap.docs.forEach(d => {
      const idx = d.data();
      if (Array.isArray(idx.embedding)) {
        embeddingMap.set(idx.fileId || d.id, idx.embedding);
      }
    });

    // Generate query embedding if we have indexed embeddings
    let queryEmbedding: number[] | null = null;
    if (embeddingMap.size > 0) {
      try {
        const ai = await getGeminiClient();
        queryEmbedding = await embedText(ai, qText);
      } catch (e) {
        console.warn('[PhotoSearch] Query embedding failed, falling back to keyword search:', e);
      }
    }

    const qLower = qText.toLowerCase();
    const qTerms = qLower.split(/\s+/).filter(t => t.length > 1);
    const filterTags = Array.isArray(tags) ? tags.map((t: string) => t.toLowerCase()) : [];

    const scored: Array<{ file: any; score: number; matchReason?: string; albumTitle?: string }> = [];

    for (const doc of filesSnap.docs) {
      const file = doc.data();
      if (!String(file.mimeType || '').startsWith('image/')) continue;
      if (file.approvalStatus && file.approvalStatus !== 'approved') continue;
      if (albumId && file.albumId !== albumId) continue;
      if (weekendKey && file.weekendKey !== weekendKey) continue;
      if (eventId && file.eventId !== eventId) continue;
      if (filterTags.length > 0) {
        const fTags = (file.tags || []).map((t: string) => t.toLowerCase());
        if (!filterTags.every((ft: string) => fTags.includes(ft))) continue;
      }

      const albumTitle = file.albumId ? albumTitleMap.get(file.albumId) : undefined;
      const haystack = [
        file.aiDescription || '',
        ...(file.aiTags || []),
        ...(file.tags || []),
        file.caption || '',
        file.eventName || '',
        albumTitle || '',
        file.originalName || '',
      ]
        .join(' ')
        .toLowerCase();

      // Keyword score (0..1)
      let keywordScore = 0;
      if (haystack.includes(qLower)) {
        keywordScore = 1.0;
      } else if (qTerms.length > 0) {
        const matchedTerms = qTerms.filter(term => haystack.includes(term));
        keywordScore = matchedTerms.length / qTerms.length;
      }

      // Semantic score (0..1)
      let semanticScore = 0;
      const vec = embeddingMap.get(file.id);
      if (queryEmbedding && vec) {
        semanticScore = Math.max(0, cosineSimilarity(queryEmbedding, vec));
      }

      const combinedScore = queryEmbedding && vec
        ? semanticScore * 0.7 + keywordScore * 0.3
        : keywordScore;

      // Threshold so irrelevant photos don't clutter results
      const threshold = queryEmbedding && vec ? 0.48 : 0.25;
      if (combinedScore >= threshold || keywordScore >= 0.5) {
        let matchReason = '';
        if (keywordScore >= 0.5 && file.aiDescription) {
          matchReason = file.aiDescription;
        } else if (semanticScore >= 0.55 && file.aiDescription) {
          matchReason = file.aiDescription;
        } else if (file.eventName && file.eventName.toLowerCase().includes(qLower)) {
          matchReason = `Event: ${file.eventName}`;
        } else if (albumTitle && albumTitle.toLowerCase().includes(qLower)) {
          matchReason = `Album: ${albumTitle}`;
        }

        scored.push({
          file,
          score: Number(combinedScore.toFixed(4)),
          matchReason: matchReason || undefined,
          albumTitle,
        });
      }
    }

    scored.sort((a, b) => b.score - a.score);

    return res.json({
      results: scored.slice(0, Math.min(Number(limit) || 60, 120)),
      indexedCount: embeddingMap.size,
    });
  } catch (err: any) {
    console.error('[PhotoSearch] handleSearchPhotos error:', err);
    return res.status(500).json({ error: err?.message || 'Failed to search photos.' });
  }
};
