// Curated Church Email Templates:
// - 6 Full Newsletter Recipes (built from our modular church sections)
// - 24 Ready-to-Send Ministry Email Sequences across 7 series
// Uses live merge tags ({firstName}, {churchName}) so emails personalize automatically.

import type { EmailBlock } from '../components/EmailBuilder';

export type EmailTemplateCategory =
  | 'newsletters'
  | 'welcome'
  | 'events'
  | 'announcements'
  | 'giving'
  | 'sermons'
  | 'volunteers'
  | 'seasonal';

export interface EmailTemplateDefinition {
  id: string;
  kind: 'newsletter' | 'sequence';
  category: EmailTemplateCategory;
  name: string;
  description: string;
  subject: string;
  previewText: string;
  recommendedTiming?: string;
  sequenceName?: string;
  sequenceOrder?: number;
  whyItWorks: string;
  /** Plain-text body used when loading into Quick Send Email */
  quickSendBody: string;
  /** Structured blocks used when creating a full campaign in the Email Builder */
  buildBlocks: (churchName?: string) => EmailBlock[];
}

export const EMAIL_TEMPLATE_CATEGORIES: { id: 'all' | EmailTemplateCategory | 'saved'; label: string }[] = [
  { id: 'all', label: 'All Templates' },
  { id: 'newsletters', label: 'Full Newsletters' },
  { id: 'welcome', label: 'Welcome Series' },
  { id: 'events', label: 'Events' },
  { id: 'announcements', label: 'Announcements' },
  { id: 'giving', label: 'Giving' },
  { id: 'sermons', label: 'Sermons' },
  { id: 'volunteers', label: 'Volunteers' },
  { id: 'seasonal', label: 'Holiday & Seasonal' },
  { id: 'saved', label: 'My Saved Templates' },
];

const mkId = (prefix: string) => `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

function letterBlocks(opts: {
  greeting: string;
  body: string;
  signoff?: string;
  authorName?: string;
  authorTitle?: string;
  ctaText?: string;
  ctaUrl?: string;
}): EmailBlock[] {
  const blocks: EmailBlock[] = [
    {
      id: mkId('sec'),
      type: 'pastor_letter',
      content: {
        greeting: opts.greeting,
        body: opts.body,
        signoff: opts.signoff || 'Warmly,',
        authorName: opts.authorName || 'Your Pastoral Team',
        authorTitle: opts.authorTitle || '',
        avatarUrl: '',
      },
    },
  ];
  if (opts.ctaText) {
    blocks.push({
      id: mkId('btn'),
      type: 'button',
      content: {
        text: opts.ctaText,
        url: opts.ctaUrl || '#',
        align: 'center',
        size: 'medium',
        borderRadius: 'rounded',
        color: '',
        textColor: '#ffffff',
      },
    });
  }
  return blocks;
}

// ─── 6 Full Newsletter Recipes ────────────────────────────────────────────────

export const FULL_NEWSLETTER_TEMPLATES: EmailTemplateDefinition[] = [
  {
    id: 'nl_weekly_update',
    kind: 'newsletter',
    category: 'newsletters',
    name: 'The Weekly Church Update',
    description: 'Featured announcement + dated event list + quick church notes.',
    subject: 'This Week at {churchName}',
    previewText: 'What is happening this Sunday, upcoming events, and two quick notes.',
    recommendedTiming: 'Every Thursday or Friday morning',
    whyItWorks: 'Short, scannable 3-card structure built for phone reading—highlights one top story, upcoming dates with SEP 07 tiles, and quick reminders.',
    quickSendBody: 'Hi {firstName},\n\nHere is a quick look at what is happening this week at {churchName}.\n\nWe would love to see you this Sunday!\n\nWarmly,\nYour Pastoral Team',
    buildBlocks: (churchName = 'Our Church') => [
      {
        id: mkId('sec'),
        type: 'featured_card',
        content: {
          eyebrow: 'THIS SUNDAY',
          title: `See You This Weekend at ${churchName}`,
          body: 'We are continuing our Sunday teaching series together. Come early for coffee in the lobby and bring a friend!',
          imageUrl: '',
          buttonText: 'Plan Your Sunday',
          buttonUrl: '#',
          buttonStyle: 'solid',
        },
      },
      {
        id: mkId('sec'),
        type: 'dated_event_list',
        content: {
          heading: 'Coming Up',
          items: [
            { id: 'ev1', date: 'Sep 7, 2026', title: 'Fall Kickoff Sunday', meta: '9:00 & 11:00 AM · Main Campus', url: '#', linkText: 'Details' },
            { id: 'ev2', date: 'Sep 14, 2026', title: 'Newcomer Lunch', meta: '12:15 PM · Fellowship Hall', url: '#', linkText: 'RSVP' },
            { id: 'ev3', date: 'Sep 20, 2026', title: 'Community Serve Day', meta: '8:30 AM · Check-in at Lobby', url: '#', linkText: 'Sign Up' },
          ],
        },
      },
      {
        id: mkId('sec'),
        type: 'notice_list',
        content: {
          heading: 'Quick Notes',
          items: [
            { id: 'n1', title: 'Kids Check-In Opens Early', body: 'Nursery and elementary rooms open 15 minutes before each service.', linkText: '', url: '' },
            { id: 'n2', title: 'Need Prayer This Week?', body: 'Our elders and care team pray over every request received each week.', linkText: 'Submit a prayer request', url: '#' },
          ],
        },
      },
    ],
  },
  {
    id: 'nl_event_push',
    kind: 'newsletter',
    category: 'newsletters',
    name: 'The Big Event Push',
    description: 'Featured event hero + time-slotted schedule + map & directions.',
    subject: 'You are invited: Fall Community Night',
    previewText: 'Everything you need to know—schedule, parking, and quick RSVP.',
    recommendedTiming: '1–2 weeks before a major church event',
    whyItWorks: 'Dedicated single-focus email that answers every practical question (what, when, where, parking) so families feel confident RSVPing.',
    quickSendBody: 'Hi {firstName},\n\nWe would love for you to join us for our upcoming event! RSVP today so we can save your spot.',
    buildBlocks: () => [
      {
        id: mkId('sec'),
        type: 'featured_card',
        content: {
          eyebrow: 'SPECIAL EVENT',
          title: 'Fall Community Night',
          body: 'Bring the whole family for dinner on the lawn, games for the kids, and an evening of connection with neighbors and friends.',
          imageUrl: '',
          buttonText: 'RSVP Now',
          buttonUrl: '#',
          buttonStyle: 'solid',
        },
      },
      {
        id: mkId('sec'),
        type: 'event_schedule',
        content: {
          eyebrow: 'EVENT SCHEDULE',
          heading: 'What the Evening Looks Like',
          slots: [
            { id: 'sl1', time: '5:30 PM', title: 'Doors Open & Food Trucks', subtitle: 'South Courtyard' },
            { id: 'sl2', time: '6:15 PM', title: 'Family Games & Live Acoustic Set', subtitle: 'Main Lawn' },
            { id: 'sl3', time: '7:30 PM', title: 'Dessert & Wrap-Up', subtitle: 'Fire Pits & Patio' },
          ],
        },
      },
      {
        id: mkId('sec'),
        type: 'map_card',
        content: {
          eyebrow: 'WHERE TO GO',
          venueName: 'Main Campus Lawn',
          address: '123 Oak Street, Austin, TX 78701',
          notes: 'Free parking is available in the North Lot. Strollers and lawn chairs are welcome!',
          ctaText: 'Get directions',
        },
      },
    ],
  },
  {
    id: 'nl_new_sermon_series',
    kind: 'newsletter',
    category: 'newsletters',
    name: 'New Sermon Series & Recap',
    description: 'Featured sermon video + recent messages list + worship/guide resources.',
    subject: 'Missed Sunday? Watch our latest message',
    previewText: 'Watch the full sermon, listen to Sunday’s worship set list, and grab the discussion guide.',
    recommendedTiming: 'Monday or Tuesday after Sunday service',
    whyItWorks: 'Extends Sunday into the week by combining YouTube sermon replay with Spotify worship links and small group discussion questions.',
    quickSendBody: 'Hi {firstName},\n\nIf you missed Sunday or want to revisit the message, you can watch the full sermon online now.',
    buildBlocks: () => [
      {
        id: mkId('sec'),
        type: 'sermon_card',
        content: {
          series: 'CURRENT SERIES',
          title: 'Finding Peace in a Hurried World',
          speaker: 'Lead Pastor',
          date: 'Sunday Message',
          summary: 'A practical look at slowing down, practicing Sabbath, and building margin for what matters most.',
          videoUrl: '',
          thumbnailUrl: '',
          buttonText: 'Watch Message',
        },
      },
      {
        id: mkId('sec'),
        type: 'sermons_list',
        content: {
          heading: 'Catch Up on the Series',
          items: [
            { id: 's1', title: 'Week 2: Margin & Rest', meta: 'Last Sunday · 36 min', videoUrl: '#', thumbnailUrl: '' },
            { id: 's2', title: 'Week 1: Why We Hurry', meta: '2 weeks ago · 38 min', videoUrl: '#', thumbnailUrl: '' },
          ],
        },
      },
      {
        id: mkId('sec'),
        type: 'resource_list',
        content: {
          heading: 'Go Deeper This Week',
          items: [
            { id: 'r1', badge: 'PLAYLIST', title: 'Sunday Worship Set List', subtitle: 'Listen on Spotify throughout the week', url: '#', linkText: 'Listen' },
            { id: 'r2', badge: 'PDF GUIDE', title: 'Small Group Discussion Guide', subtitle: 'Scripture reading & reflection questions', url: '#', linkText: 'Download' },
          ],
        },
      },
    ],
  },
  {
    id: 'nl_first_time_visitor',
    kind: 'newsletter',
    category: 'newsletters',
    name: 'First-Time Visitor Welcome',
    description: 'Warm pastoral welcome + What to Expect + Map + Featured Sermon.',
    subject: 'We would love to welcome you this Sunday, {firstName}',
    previewText: 'Service times, parking, kids check-in, and what to expect on your first visit.',
    recommendedTiming: 'Before a guest’s first Sunday visit',
    whyItWorks: 'Removes first-visit anxiety by leading with warmth and clear logistics (parking, childcare, dress code) plus a preview sermon.',
    quickSendBody: 'Hi {firstName},\n\nWe are so glad you are planning to visit us! Here is everything you need to know for Sunday morning.',
    buildBlocks: () => [
      {
        id: mkId('sec'),
        type: 'pastor_letter',
        content: {
          greeting: 'Hi {firstName},',
          body: 'We are so glad you are thinking about visiting us this Sunday! Visiting a new church can feel like a big step, so we put together a few quick details below to make your morning relaxed and easy.\n\nJust reply to this email if you have any questions at all—we would love to meet you in the lobby!',
          signoff: 'See you Sunday,',
          authorName: 'Your Pastoral Team',
          authorTitle: '',
          avatarUrl: '',
        },
      },
      {
        id: mkId('sec'),
        type: 'what_to_expect',
        content: {
          heading: 'What to Expect on Sunday',
          subtitle: 'Here is everything you need to feel right at home.',
          items: [
            { id: 'w1', icon: 'clock', label: 'Service Times', detail: 'Sundays at 9:00 AM & 11:00 AM (about 65 minutes).' },
            { id: 'w2', icon: 'car', label: 'Guest Parking', detail: 'Reserved first-time guest spots right by the front doors.' },
            { id: 'w3', icon: 'kids', label: 'Kids Ministry', detail: 'Safe, fun rooms for nursery through 5th grade.' },
            { id: 'w4', icon: 'coffee', label: 'What to Wear', detail: 'Come as you are—jeans and coffee are always welcome.' },
          ],
        },
      },
      {
        id: mkId('sec'),
        type: 'map_card',
        content: {
          eyebrow: 'DIRECTIONS',
          venueName: 'Main Campus',
          address: '123 Oak Street, Austin, TX 78701',
          notes: 'Look for the Welcome Tent right outside the main entrance.',
          ctaText: 'Get directions',
        },
      },
    ],
  },
  {
    id: 'nl_campaign_update',
    kind: 'newsletter',
    category: 'newsletters',
    name: 'Generosity & Campaign Update',
    description: 'Pastor’s thank-you letter + Budget/Campaign progress bar + Ways to Give.',
    subject: 'Thank you for your generosity—here is where we stand',
    previewText: 'A quick update on our giving progress and the stories your generosity is making possible.',
    recommendedTiming: 'Monthly during a campaign or quarterly',
    whyItWorks: 'Leads with gratitude and transparent visual progress before offering simple ways to participate.',
    quickSendBody: 'Hi {firstName},\n\nThank you for your faithful generosity! Here is a quick update on how God is moving through our church.',
    buildBlocks: () => [
      {
        id: mkId('sec'),
        type: 'pastor_letter',
        content: {
          greeting: 'Dear {firstName},',
          body: 'I wanted to take a moment to say thank you. Because of the faithful generosity of our church family, more kids are hearing about Jesus, more neighbors are being served, and our ministry is thriving.\n\nHere is a quick snapshot of where we stand together this season.',
          signoff: 'Grateful for you,',
          authorName: 'Lead Pastor',
          authorTitle: '',
          avatarUrl: '',
        },
      },
      {
        id: mkId('sec'),
        type: 'budget_update',
        content: {
          eyebrow: 'GENEROSITY UPDATE',
          heading: 'Year-to-Date Progress',
          currentAmount: 412500,
          goalAmount: 500000,
          note: 'Every gift—large or small—directly supports local outreach, kids & students, and Sunday worship.',
          buttonText: 'Give Online',
          buttonUrl: '#',
        },
      },
      {
        id: mkId('sec'),
        type: 'ways_to_give',
        content: {
          heading: 'Ways to Give',
          subtitle: 'Choose whatever option is simplest for your family.',
          options: [
            { id: 'g1', title: 'Give Online', detail: 'One-time or recurring giving in under a minute.', url: '#', linkText: 'Give Now' },
            { id: 'g2', title: 'On Sundays', detail: 'Giving boxes are located near the auditorium exits.', url: '', linkText: '' },
          ],
        },
      },
    ],
  },
  {
    id: 'nl_holiday_invite',
    kind: 'newsletter',
    category: 'newsletters',
    name: 'Holiday / Christmas & Easter Invite',
    description: 'Festive hero + Holiday service times schedule + What to Expect + Map.',
    subject: 'Join us for Christmas Eve at {churchName}',
    previewText: 'Service times, candlelight details, kids ministry info, and directions.',
    recommendedTiming: '2 weeks before Christmas Eve or Easter Sunday',
    whyItWorks: 'Easy to forward to friends and neighbors—puts service times, childcare, and directions front and center.',
    quickSendBody: 'Hi {firstName},\n\nWe would love to celebrate with you and your family! See our holiday service times and invite a friend.',
    buildBlocks: () => [
      {
        id: mkId('sec'),
        type: 'featured_card',
        content: {
          eyebrow: 'CELEBRATE WITH US',
          title: 'Christmas Eve Candlelight Services',
          body: 'Gather with family and friends for 60 minutes of favorite carols, a hopeful message, and candlelight. Feel free to forward this email to anyone you would love to invite!',
          imageUrl: '',
          buttonText: 'View Service Details',
          buttonUrl: '#',
          buttonStyle: 'solid',
        },
      },
      {
        id: mkId('sec'),
        type: 'event_schedule',
        content: {
          eyebrow: 'SERVICE TIMES',
          heading: 'Choose a Time That Fits Your Family',
          slots: [
            { id: 'sl1', time: '3:00 PM', title: 'Family Service', subtitle: 'Nursery & Preschool available' },
            { id: 'sl2', time: '5:00 PM', title: 'Candlelight Service', subtitle: 'Nursery available · Hot cocoa in lobby' },
            { id: 'sl3', time: '7:00 PM', title: 'Evening Candlelight Service', subtitle: 'All ages welcome in auditorium' },
          ],
        },
      },
      {
        id: mkId('sec'),
        type: 'map_card',
        content: {
          eyebrow: 'LOCATION & PARKING',
          venueName: 'Main Campus',
          address: '123 Oak Street, Austin, TX 78701',
          notes: 'Doors open 30 minutes early for warm cider and family photos.',
          ctaText: 'Get directions',
        },
      },
    ],
  },
];

// ─── 24 Ready-to-Send Ministry Email Sequences (7 Series) ─────────────────────

export const SEQUENCE_EMAIL_TEMPLATES: EmailTemplateDefinition[] = [
  // 1. Welcome Series (4)
  {
    id: 'seq_welcome_1',
    kind: 'sequence',
    category: 'welcome',
    sequenceName: 'Welcome Series',
    sequenceOrder: 1,
    name: '1. Pre-Visit Welcome',
    description: 'Warm note sent before a guest’s first Sunday.',
    recommendedTiming: 'Before their first Sunday',
    subject: 'Looking forward to meeting you Sunday, {firstName}',
    previewText: 'Parking, kids check-in, and what to expect when you arrive.',
    whyItWorks: 'Personal tone from a real pastor lowers first-visit nervousness and invites a direct reply.',
    quickSendBody: 'Hi {firstName},\n\nWe are so glad you are planning to visit us this Sunday! Services are at 9:00 and 11:00 AM, and we have reserved guest parking right near the main entrance.\n\nIf you are bringing kids, our team at the Welcome Desk will walk you straight to check-in. Just reply to this email if you have any questions at all.\n\nSee you soon,\nYour Pastoral Team',
    buildBlocks: () => letterBlocks({
      greeting: 'Hi {firstName},',
      body: 'We are so glad you are planning to visit us this Sunday! Services are at 9:00 and 11:00 AM, and we have reserved guest parking right near the main entrance.\n\nIf you are bringing kids, our team at the Welcome Desk will walk you straight to check-in. Just reply to this email if you have any questions at all.',
      signoff: 'See you soon,',
      ctaText: 'Plan Your Visit',
    }),
  },
  {
    id: 'seq_welcome_2',
    kind: 'sequence',
    category: 'welcome',
    sequenceName: 'Welcome Series',
    sequenceOrder: 2,
    name: '2. Thank You for Visiting',
    description: 'Simple, genuine thank-you sent within 24 hours of their first visit.',
    recommendedTiming: 'Within 1 day of their visit',
    subject: 'So glad you were with us yesterday, {firstName}!',
    previewText: 'Thank you for spending part of your Sunday with us.',
    whyItWorks: 'No heavy ask—just sincere gratitude and an open door to reply.',
    quickSendBody: 'Hi {firstName},\n\nThank you for spending part of your Sunday with us! We know visiting a new church takes courage, and we hope you felt genuinely welcomed.\n\nNo pressure or big ask today—just wanted to say thank you for coming. If there is anything we can pray for you about this week, hit reply and let me know.\n\nWarmly,\nYour Pastoral Team',
    buildBlocks: () => letterBlocks({
      greeting: 'Hi {firstName},',
      body: 'Thank you for spending part of your Sunday with us! We know visiting a new church takes courage, and we hope you felt genuinely welcomed.\n\nNo pressure or big ask today—just wanted to say thank you for coming. If there is anything we can pray for you about this week, hit reply and let me know.',
      signoff: 'Warmly,',
    }),
  },
  {
    id: 'seq_welcome_3',
    kind: 'sequence',
    category: 'welcome',
    sequenceName: 'Welcome Series',
    sequenceOrder: 3,
    name: '3. One Easy Next Step',
    description: 'Low-pressure invite to coffee, lunch, or a welcome class.',
    recommendedTiming: '3–5 days after their visit',
    subject: 'Coffee or lunch on us, {firstName}?',
    previewText: 'One simple way to meet a few people—no commitment required.',
    whyItWorks: 'Offers one clear, low-friction next step instead of overwhelming newcomers with 10 programs.',
    quickSendBody: 'Hi {firstName},\n\nHope your week is going well! If you are curious to meet a few folks from our church in a relaxed setting, we host a casual 30-minute Newcomer Lunch right after the 11:00 AM service.\n\nFree food, childcare provided, and zero pressure. Let us know if you would like to join us!\n\nWarmly,\nYour Pastoral Team',
    buildBlocks: () => letterBlocks({
      greeting: 'Hi {firstName},',
      body: 'Hope your week is going well! If you are curious to meet a few folks from our church in a relaxed setting, we host a casual 30-minute Newcomer Lunch right after the 11:00 AM service.\n\nFree food, childcare provided, and zero pressure. We would love to save you a seat!',
      signoff: 'Warmly,',
      ctaText: 'Save a Seat at Newcomer Lunch',
    }),
  },
  {
    id: 'seq_welcome_4',
    kind: 'sequence',
    category: 'welcome',
    sequenceName: 'Welcome Series',
    sequenceOrder: 4,
    name: '4. Where People Connect',
    description: 'Invite to small groups or a serving team after a couple of weeks.',
    recommendedTiming: '~2 weeks after their visit',
    subject: 'The best way to feel at home here',
    previewText: 'Sunday is great, but real friendships happen in smaller circles.',
    whyItWorks: 'Focuses on community and belonging rather than organizational announcements.',
    quickSendBody: 'Hi {firstName},\n\nSundays are a great place to start, but most people tell us they really started feeling at home once they joined a small group or served alongside a few friends.\n\nIf you would like to browse open groups near your neighborhood, take a quick look below—or reply and I will personally help you find a great fit.\n\nGrace & peace,\nYour Pastoral Team',
    buildBlocks: () => letterBlocks({
      greeting: 'Hi {firstName},',
      body: 'Sundays are a great place to start, but most people tell us they really started feeling at home once they joined a small group or served alongside a few friends.\n\nIf you would like to browse open groups near your neighborhood, take a quick look below—or reply and I will personally help you find a great fit.',
      signoff: 'Grace & peace,',
      ctaText: 'Explore Small Groups',
    }),
  },

  // 2. Event Series (4)
  {
    id: 'seq_event_1',
    kind: 'sequence',
    category: 'events',
    sequenceName: 'Event Series',
    sequenceOrder: 1,
    name: '1. Event Invitation',
    description: 'Initial save-the-date & RSVP invite.',
    recommendedTiming: '2–3 weeks before event',
    subject: 'You are invited: join us for [Event Name]',
    previewText: 'Save your spot—here is what we have planned.',
    whyItWorks: 'Leads with why the event matters and makes RSVPing a single tap.',
    quickSendBody: 'Hi {firstName},\n\nWe would love for you to join us for our upcoming event! It is going to be a great time to connect, share a meal, and build community together.\n\nClick below to grab your spot so we can plan food and seating.\n\nHope to see you there!',
    buildBlocks: () => letterBlocks({
      greeting: 'Hi {firstName},',
      body: 'We would love for you to join us for our upcoming event! It is going to be a great time to connect, share a meal, and build community together.\n\nGrab your spot below so we can plan food and seating—and feel free to invite a friend!',
      ctaText: 'RSVP Now',
    }),
  },
  {
    id: 'seq_event_2',
    kind: 'sequence',
    category: 'events',
    sequenceName: 'Event Series',
    sequenceOrder: 2,
    name: '2. Week-Of Reminder',
    description: 'Friendly nudge with practical logistics.',
    recommendedTiming: 'The week of the event',
    subject: 'This week: quick details for [Event Name]',
    previewText: 'Time, parking, and everything you need to know.',
    whyItWorks: 'Short, practical reminder catches people who meant to RSVP earlier.',
    quickSendBody: 'Hi {firstName},\n\nJust a quick reminder that our event is coming up this week! We still have a few spots open if you have not had a chance to sign up yet.\n\nDoors open 15 minutes early and parking is free in the main lot. We cannot wait to see you!',
    buildBlocks: () => letterBlocks({
      greeting: 'Hi {firstName},',
      body: 'Just a quick reminder that our event is coming up this week! We still have a few spots open if you have not had a chance to sign up yet.\n\nDoors open 15 minutes early and parking is free in the main lot. We cannot wait to see you!',
      ctaText: 'Reserve Your Spot',
    }),
  },
  {
    id: 'seq_event_3',
    kind: 'sequence',
    category: 'events',
    sequenceName: 'Event Series',
    sequenceOrder: 3,
    name: '3. Last Call',
    description: 'Final day-before registration reminder.',
    recommendedTiming: 'Day before registration closes',
    subject: 'Last call to sign up for [Event Name]',
    previewText: 'Registration closes tonight—takes 30 seconds.',
    whyItWorks: 'Clear deadline drives the biggest spike in registrations without sounding pushy.',
    quickSendBody: 'Hi {firstName},\n\nQuick heads-up—registration closes tonight so we can finalize our headcount. If you are planning to come, tap the link below so we have a spot ready for you!\n\nSee you soon!',
    buildBlocks: () => letterBlocks({
      greeting: 'Hi {firstName},',
      body: 'Quick heads-up—registration closes tonight so we can finalize our headcount. If you are planning to come, tap the button below so we have a spot ready for you!',
      ctaText: 'Sign Up Before Tonight',
    }),
  },
  {
    id: 'seq_event_4',
    kind: 'sequence',
    category: 'events',
    sequenceName: 'Event Series',
    sequenceOrder: 4,
    name: '4. Post-Event Thank You',
    description: 'Warm follow-up sharing gratitude and photos.',
    recommendedTiming: 'The Monday after',
    subject: 'Thank you for making [Event Name] so special!',
    previewText: 'Grateful for everyone who showed up and served.',
    whyItWorks: 'Celebrates the community and reinforces connection while memories are fresh.',
    quickSendBody: 'Hi {firstName},\n\nThank you so much for being part of our event! Seeing our church family gather, laugh, and serve together was such a gift.\n\nWe would love to hear your favorite moment—just hit reply and let us know!',
    buildBlocks: () => letterBlocks({
      greeting: 'Hi {firstName},',
      body: 'Thank you so much for being part of our event! Seeing our church family gather, laugh, and serve together was such a gift.\n\nWe would love to hear your favorite moment—just hit reply and let us know!',
      signoff: 'With gratitude,',
    }),
  },

  // 3. Announcements (3)
  {
    id: 'seq_ann_1',
    kind: 'sequence',
    category: 'announcements',
    sequenceName: 'Announcements',
    sequenceOrder: 1,
    name: 'Single Important Announcement',
    description: 'Dedicated email when one topic deserves full attention.',
    recommendedTiming: 'When one thing needs its own email',
    subject: 'Important update from our leadership team',
    previewText: 'Sharing a quick, exciting update with our church family.',
    whyItWorks: 'Eliminates clutter so your congregation actually reads the one announcement that matters.',
    quickSendBody: 'Hi {firstName},\n\nWe wanted to share an important update with you directly before Sunday. [Add 2–3 clear paragraphs explaining what is happening and why it matters.]\n\nThank you for being part of this community!',
    buildBlocks: () => letterBlocks({
      greeting: 'Dear {firstName},',
      body: 'We wanted to share an important update with you directly before Sunday.\n\n[Share the key announcement in 2–3 short paragraphs—what is happening, why it matters, and any next step.]\n\nIf you have any questions, simply reply to this email.',
      ctaText: 'Read Full Details',
    }),
  },
  {
    id: 'seq_ann_2',
    kind: 'sequence',
    category: 'announcements',
    sequenceName: 'Announcements',
    sequenceOrder: 2,
    name: 'Short Weekly Digest',
    description: 'Crisp 3-bullet weekly update for busy readers.',
    recommendedTiming: 'Every week',
    subject: '3 quick things for this weekend',
    previewText: 'Sunday service, upcoming dates, and one way to get involved.',
    whyItWorks: 'Ultra-scannable format respects busy inboxes and boosts open rates.',
    quickSendBody: 'Hi {firstName},\n\nHere are 3 quick things to know for this weekend:\n\n1. Sunday Worship: Services at 9:00 & 11:00 AM.\n2. Coming Up: [Event name & date].\n3. Serve With Us: [One quick ministry need].\n\nSee you Sunday!',
    buildBlocks: () => [
      {
        id: mkId('sec'),
        type: 'notice_list',
        content: {
          heading: '3 Things for This Weekend',
          items: [
            { id: 'n1', title: '1. Sunday Worship at 9:00 & 11:00 AM', body: 'Join us in person or online as we continue our current series.', linkText: '', url: '' },
            { id: 'n2', title: '2. Coming Up Next Week', body: 'Add your next key event or group kickoff here.', linkText: 'Learn more', url: '#' },
            { id: 'n3', title: '3. Pray & Care Together', body: 'Let our pastoral team know how we can support your family this week.', linkText: 'Share a prayer request', url: '#' },
          ],
        },
      },
    ],
  },
  {
    id: 'seq_ann_3',
    kind: 'sequence',
    category: 'announcements',
    sequenceName: 'Announcements',
    sequenceOrder: 3,
    name: 'Service Change / Weather Cancellation',
    description: 'Clear, calm notice when weather or schedules change.',
    recommendedTiming: 'As soon as plans change',
    subject: 'Important: Schedule update for this Sunday',
    previewText: 'Please read before heading to campus—updated service plan inside.',
    whyItWorks: 'Puts the decision in the very first sentence so families don’t have to hunt for the answer.',
    quickSendBody: 'Hi {firstName},\n\nDue to weather and road conditions, we are moving this Sunday’s services ONLINE ONLY at 10:00 AM so everyone can stay safe and warm at home.\n\nWatch live with us using the link below, and please help spread the word to a friend!',
    buildBlocks: () => letterBlocks({
      greeting: 'Hi {firstName},',
      body: 'Due to weather and road conditions, we are moving this Sunday’s services ONLINE ONLY at 10:00 AM so everyone can stay safe and warm at home.\n\nGather in the living room, grab a cup of coffee, and worship with us live using the button below. Please help pass this along to a friend!',
      signoff: 'Stay safe,',
      ctaText: 'Watch Online at 10:00 AM',
    }),
  },

  // 4. Giving Series (3)
  {
    id: 'seq_giving_1',
    kind: 'sequence',
    category: 'giving',
    sequenceName: 'Giving Series',
    sequenceOrder: 1,
    name: '1. Ways to Give',
    description: 'Helpful, low-pressure overview of giving options.',
    recommendedTiming: 'Once or twice a year',
    subject: 'Thank you for your generosity, {firstName}',
    previewText: 'A quick thank-you and simple ways to support ministry here.',
    whyItWorks: 'Frames giving around gratitude and mission impact rather than obligation.',
    quickSendBody: 'Hi {firstName},\n\nThank you for helping make our church a place of hope and practical care in our city. For anyone who has asked about setting up online or recurring giving, we put all the simple options in one place below.',
    buildBlocks: () => [
      {
        id: mkId('sec'),
        type: 'ways_to_give',
        content: {
          heading: 'Ways to Give',
          subtitle: 'Thank you for your generosity—every gift fuels local care, kids & students, and outreach.',
          options: [
            { id: 'g1', title: 'Give Online', detail: 'Fast, secure one-time or recurring giving.', url: '#', linkText: 'Give Online' },
            { id: 'g2', title: 'In Person on Sundays', detail: 'Giving boxes are located at the back of the auditorium.', url: '', linkText: '' },
            { id: 'g3', title: 'By Mail', detail: 'Send checks to our church office anytime.', url: '', linkText: '' },
          ],
        },
      },
    ],
  },
  {
    id: 'seq_giving_2',
    kind: 'sequence',
    category: 'giving',
    sequenceName: 'Giving Series',
    sequenceOrder: 2,
    name: '2. Year-End Giving Reminder',
    description: 'Grateful December reflection + tax-deductible deadline.',
    recommendedTiming: 'Early to mid-December',
    subject: 'Thank you for an incredible year, {firstName}',
    previewText: 'Celebrating what God did this year + year-end giving deadline (Dec 31).',
    whyItWorks: 'Celebrates concrete impact first and provides a clear Dec 31 deadline for year-end donors.',
    quickSendBody: 'Hi {firstName},\n\nAs the year wraps up, we are overwhelmed with gratitude for what God has done in and through our church family.\n\nIf you are planning a year-end tax-deductible gift, online gifts must be submitted by December 31 at 11:59 PM. Thank you for partnering with us!',
    buildBlocks: () => letterBlocks({
      greeting: 'Dear {firstName},',
      body: 'As this year wraps up, we are deeply grateful for everything God has done in and through our church family—from welcoming new families to serving neighbors across our city.\n\nIf you are planning a year-end tax-deductible gift, online gifts can be made anytime through December 31 at 11:59 PM. Thank you for your partnership in the gospel!',
      signoff: 'With deep gratitude,',
      ctaText: 'Make a Year-End Gift',
    }),
  },
  {
    id: 'seq_giving_3',
    kind: 'sequence',
    category: 'giving',
    sequenceName: 'Giving Series',
    sequenceOrder: 3,
    name: '3. Monthly Campaign Update',
    description: 'Transparent milestone update during a building or generosity initiative.',
    recommendedTiming: 'Monthly during a campaign',
    subject: 'Look what God is doing through your generosity',
    previewText: 'Our latest campaign milestone and what comes next.',
    whyItWorks: 'Visual progress bar builds momentum and honors donors with transparency.',
    quickSendBody: 'Hi {firstName},\n\nHere is our monthly generosity update! Thank you to every family who has prayed, pledged, and given toward our shared vision.',
    buildBlocks: () => [
      {
        id: mkId('sec'),
        type: 'budget_update',
        content: {
          eyebrow: 'CAMPAIGN UPDATE',
          heading: 'Building Together Progress',
          currentAmount: 612400,
          goalAmount: 1000000,
          note: 'Thank you for every prayer and gift bringing this vision to life for the next generation.',
          buttonText: 'Give Toward the Campaign',
          buttonUrl: '#',
        },
      },
    ],
  },

  // 5. Sermons Series (3)
  {
    id: 'seq_sermon_1',
    kind: 'sequence',
    category: 'sermons',
    sequenceName: 'Sermon Series',
    sequenceOrder: 1,
    name: '1. Monday Sermon Recap',
    description: 'Watch link + 1 takeaway + reflection question.',
    recommendedTiming: 'Monday or Tuesday after Sunday',
    subject: 'Sunday’s message + one question for your week',
    previewText: 'Watch the replay in case you missed it or want to share it.',
    whyItWorks: 'Turns a Sunday sermon into a practical Monday encouragement.',
    quickSendBody: 'Hi {firstName},\n\nIn case you missed Sunday—or want to share the message with a friend—the full video is now live.\n\nOne question to carry into your week: Where is God inviting you to slow down and trust Him today?',
    buildBlocks: () => [
      {
        id: mkId('sec'),
        type: 'sermon_card',
        content: {
          series: 'SUNDAY RECAP',
          title: 'Sunday’s Message',
          speaker: 'Lead Pastor',
          date: 'This Past Sunday',
          summary: 'Watch the full message and share it with someone who could use encouragement this week.',
          videoUrl: '',
          thumbnailUrl: '',
          buttonText: 'Watch Full Message',
        },
      },
    ],
  },
  {
    id: 'seq_sermon_2',
    kind: 'sequence',
    category: 'sermons',
    sequenceName: 'Sermon Series',
    sequenceOrder: 2,
    name: '2. New Series Launch',
    description: 'Build anticipation the week before a new teaching series.',
    recommendedTiming: 'The week before a new series starts',
    subject: 'Starting this Sunday: a brand-new series',
    previewText: 'Why we are starting this series and why it is a great Sunday to invite a friend.',
    whyItWorks: 'Week 1 of a new series is the #1 easiest Sunday for members to invite friends.',
    quickSendBody: 'Hi {firstName},\n\nThis Sunday we are kicking off a brand-new teaching series! It is a great week to be in the room—and an easy Sunday to invite a friend or neighbor to join you.',
    buildBlocks: () => [
      {
        id: mkId('sec'),
        type: 'featured_card',
        content: {
          eyebrow: 'NEW SERIES STARTING SUNDAY',
          title: 'Join Us for Week 1',
          body: 'Over the next four weeks, we are diving into practical scripture for everyday life. Week 1 is the best Sunday to jump in—and an easy one to invite a friend!',
          imageUrl: '',
          buttonText: 'See Sunday Times',
          buttonUrl: '#',
          buttonStyle: 'solid',
        },
      },
    ],
  },
  {
    id: 'seq_sermon_3',
    kind: 'sequence',
    category: 'sermons',
    sequenceName: 'Sermon Series',
    sequenceOrder: 3,
    name: '3. Mid-Series Catch-Up',
    description: 'Quick playlist of recent messages for anyone who traveled.',
    recommendedTiming: 'Partway through a series',
    subject: 'Catch up before this Sunday’s message',
    previewText: 'Missed a week? Here are the messages so far in one place.',
    whyItWorks: 'Helps traveling families stay connected without falling behind.',
    quickSendBody: 'Hi {firstName},\n\nBeen traveling or out with family lately? Here is a quick way to catch up on our current teaching series before this Sunday.',
    buildBlocks: () => [
      {
        id: mkId('sec'),
        type: 'sermons_list',
        content: {
          heading: 'Catch Up on the Series',
          items: [
            { id: 's1', title: 'Week 1: Getting Started', meta: '35 min', videoUrl: '#', thumbnailUrl: '' },
            { id: 's2', title: 'Week 2: Going Deeper', meta: '37 min', videoUrl: '#', thumbnailUrl: '' },
          ],
        },
      },
    ],
  },

  // 6. Volunteer Series (3)
  {
    id: 'seq_vol_1',
    kind: 'sequence',
    category: 'volunteers',
    sequenceName: 'Volunteer Series',
    sequenceOrder: 1,
    name: '1. Volunteer Recruiting Ask',
    description: 'Specific, encouraging invitation to join a serving team.',
    recommendedTiming: 'When a team needs people',
    subject: 'Could you help us welcome families one Sunday a month?',
    previewText: 'Specific need, clear commitment, and a great team to serve alongside.',
    whyItWorks: 'Specific commitment ("one Sunday a month") gets far more yeses than vague "we need volunteers" pleas.',
    quickSendBody: 'Hi {firstName},\n\nOur Sunday Kids & Hospitality teams are growing, and we are looking for 4 friendly people who can serve just one Sunday a month.\n\nNo prior experience needed—we will pair you with an experienced teammate on day one. Reply if you are curious to try it out!',
    buildBlocks: () => letterBlocks({
      greeting: 'Hi {firstName},',
      body: 'Our Sunday Kids & Hospitality teams are growing, and we are looking for 4 friendly people who can serve just one Sunday a month.\n\nNo prior experience needed—we will pair you with an experienced teammate on day one, and you will make a huge difference for families walking through our doors.',
      ctaText: 'I’d Love to Try It Out',
    }),
  },
  {
    id: 'seq_vol_2',
    kind: 'sequence',
    category: 'volunteers',
    sequenceName: 'Volunteer Series',
    sequenceOrder: 2,
    name: '2. Pre-Serving Reminder',
    description: 'Warm, clear logistics sent 2–3 days before serving.',
    recommendedTiming: '2–3 days before serving',
    subject: 'Thank you for serving this Sunday, {firstName}!',
    previewText: 'Arrival time, huddle location, and what to expect.',
    whyItWorks: 'Makes volunteers feel appreciated and prepared before they arrive.',
    quickSendBody: 'Hi {firstName},\n\nThank you for serving this Sunday! Here is a quick reminder:\n\n• Arrival & Team Huddle: 8:15 AM in the Volunteer Lounge (coffee & pastries ready!)\n• Need a swap? Just reply to this email and we will help cover.\n\nGrateful for you!',
    buildBlocks: () => letterBlocks({
      greeting: 'Hi {firstName},',
      body: 'Thank you so much for serving this Sunday! Here are your quick details:\n\n• Arrival & Team Huddle: 8:15 AM in the Volunteer Lounge (coffee & pastries will be waiting!)\n• Need to swap? Just reply to this email and we will take care of it.\n\nWe could not do Sunday without you!',
      signoff: 'Grateful for you,',
    }),
  },
  {
    id: 'seq_vol_3',
    kind: 'sequence',
    category: 'volunteers',
    sequenceName: 'Volunteer Series',
    sequenceOrder: 3,
    name: '3. Volunteer Thank You',
    description: 'Heartfelt appreciation after a big weekend or season.',
    recommendedTiming: 'After a big weekend or season',
    subject: 'You made a real difference this weekend, {firstName}',
    previewText: 'A personal thank-you from our leadership team.',
    whyItWorks: 'Volunteers who feel seen and thanked stay energized and joyful long-term.',
    quickSendBody: 'Hi {firstName},\n\nJust wanted to pause and say THANK YOU for pouring your heart into serving our church this weekend. Because of your warmth and faithfulness, families felt genuinely cared for.\n\nWe are so grateful to serve alongside you!',
    buildBlocks: () => letterBlocks({
      greeting: 'Dear {firstName},',
      body: 'Just wanted to pause and say THANK YOU for pouring your heart into serving our church this weekend. Because of your warmth and faithfulness, families felt genuinely cared for and heard the good news of Jesus.\n\nGet some rest this week—we are so grateful to serve alongside you!',
      signoff: 'With so much gratitude,',
    }),
  },

  // 7. Seasonal / Holiday Series (4)
  {
    id: 'seq_seasonal_1',
    kind: 'sequence',
    category: 'seasonal',
    sequenceName: 'Holiday Series',
    sequenceOrder: 1,
    name: '1. Holiday Schedule Preview',
    description: 'Early calendar overview so families can plan.',
    recommendedTiming: '3–4 weeks before holiday',
    subject: 'Save the dates: Holiday schedule at {churchName}',
    previewText: 'All our upcoming holiday services and family events in one place.',
    whyItWorks: 'Gives busy families all dates early so church makes it onto the holiday calendar.',
    quickSendBody: 'Hi {firstName},\n\nThe holidays are right around the corner! Here is a quick look at all our upcoming services and family gatherings so you can mark your calendar early.',
    buildBlocks: () => [
      {
        id: mkId('sec'),
        type: 'dated_event_list',
        content: {
          heading: 'Holiday Schedule',
          items: [
            { id: 'h1', date: 'Dec 7, 2026', title: 'Family Tree Lighting & Cocoa', meta: '5:30 PM · Courtyard', url: '#', linkText: 'Details' },
            { id: 'h2', date: 'Dec 24, 2026', title: 'Christmas Eve Candlelight', meta: '3:00, 5:00 & 7:00 PM · Main Campus', url: '#', linkText: 'Times' },
          ],
        },
      },
    ],
  },
  {
    id: 'seq_seasonal_2',
    kind: 'sequence',
    category: 'seasonal',
    sequenceName: 'Holiday Series',
    sequenceOrder: 2,
    name: '2. Holiday Invite a Friend',
    description: 'Shareable invitation designed to forward to neighbors.',
    recommendedTiming: '2 weeks before Christmas Eve / Easter',
    subject: 'Who could you invite this holiday?',
    previewText: 'Easy details to forward to a friend, coworker, or neighbor.',
    whyItWorks: 'Equips members with a simple, warm invite they can forward in two taps.',
    quickSendBody: 'Hi {firstName},\n\nHoliday services are one of the easiest times all year to invite a neighbor, coworker, or friend to church. Feel free to forward this email or share our service times below!',
    buildBlocks: () => letterBlocks({
      greeting: 'Hi {firstName},',
      body: 'Holiday services are one of the easiest times all year to invite a neighbor, coworker, or friend to church—so many people are simply waiting for a personal invitation.\n\nWho is one person you could invite to sit with you? Feel free to forward this email with all the service times!',
      ctaText: 'Share Service Times',
    }),
  },
  {
    id: 'seq_seasonal_3',
    kind: 'sequence',
    category: 'seasonal',
    sequenceName: 'Holiday Series',
    sequenceOrder: 3,
    name: '3. Holiday Eve Logistics',
    description: 'Parking, doors-open time, and kids info 2–3 days prior.',
    recommendedTiming: '2–3 days before',
    subject: 'Everything you need to know for this weekend',
    previewText: 'Service times, parking tips, and kids ministry details.',
    whyItWorks: 'Eliminates day-of stress for both regulars and first-time holiday guests.',
    quickSendBody: 'Hi {firstName},\n\nWe cannot wait to celebrate with you! Doors open 30 minutes early, overflow parking is available in the North Lot, and nursery is open for ages 0–3. See you soon!',
    buildBlocks: () => letterBlocks({
      greeting: 'Hi {firstName},',
      body: 'We cannot wait to celebrate with you! Here are a few quick tips for a smooth arrival:\n\n• Doors open 30 minutes before each service\n• Extra parking is available in the North Lot with friendly golf-cart shuttles\n• Nursery & preschool rooms are open during the 3:00 & 5:00 PM services\n\nSee you soon!',
    }),
  },
  {
    id: 'seq_seasonal_4',
    kind: 'sequence',
    category: 'seasonal',
    sequenceName: 'Holiday Series',
    sequenceOrder: 4,
    name: '4. Post-Holiday Follow-Up',
    description: 'Warm note inviting holiday guests back in the new season.',
    recommendedTiming: '2–4 days after the holiday',
    subject: 'So grateful we got to celebrate together, {firstName}',
    previewText: 'What is coming up next Sunday—we would love to see you again.',
    whyItWorks: 'Bridges holiday attendance into regular Sunday connection with a warm, low-pressure invite.',
    quickSendBody: 'Hi {firstName},\n\nThank you for celebrating with us! Whether this is your church home or it was your very first time visiting, we are so glad you were in the room.\n\nWe are kicking off a brand-new series next Sunday—we would love to see you back!',
    buildBlocks: () => letterBlocks({
      greeting: 'Hi {firstName},',
      body: 'Thank you for celebrating with us! Whether this is your church home or it was your very first time visiting, we are so glad you were in the room.\n\nNext Sunday we are kicking off a brand-new series for the new season, and we would love to welcome you back!',
      signoff: 'Hope to see you soon,',
      ctaText: 'See What’s Next',
    }),
  },
];

export const ALL_EMAIL_TEMPLATES: EmailTemplateDefinition[] = [
  ...FULL_NEWSLETTER_TEMPLATES,
  ...SEQUENCE_EMAIL_TEMPLATES,
];
