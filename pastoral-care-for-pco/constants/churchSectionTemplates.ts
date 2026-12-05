// Modular Church Section Templates (Butter-inspired) organized across 8 church categories.
// Every section inherits the church's Brand Kit (primaryColor, fontFamily, etc.) automatically.

export type ChurchSectionBlockType =
  | 'dated_event_list'
  | 'event_schedule'
  | 'map_card'
  | 'featured_card'
  | 'side_photo_card'
  | 'notice_list'
  | 'pastor_letter'
  | 'sermon_card'
  | 'sermons_list'
  | 'what_to_expect'
  | 'ways_to_give'
  | 'budget_update'
  | 'resource_list'
  | 'photo_gallery';

export type ChurchSectionCategory =
  | 'events'
  | 'announcements'
  | 'sermons'
  | 'visit'
  | 'giving'
  | 'resources'
  | 'photos';

export interface ChurchSectionTemplateDef {
  id: string;
  type: ChurchSectionBlockType;
  category: ChurchSectionCategory;
  label: string;
  description: string;
  defaultContent: Record<string, any>;
}

export const CHURCH_SECTION_CATEGORIES: { id: ChurchSectionCategory; label: string }[] = [
  { id: 'events', label: 'Events' },
  { id: 'announcements', label: 'Announcements' },
  { id: 'sermons', label: 'Sermons' },
  { id: 'visit', label: 'Plan a Visit' },
  { id: 'giving', label: 'Giving' },
  { id: 'resources', label: 'Resources' },
  { id: 'photos', label: 'Photos' },
];

export const CHURCH_SECTION_BLOCK_TYPES = new Set<string>([
  'dated_event_list',
  'event_schedule',
  'map_card',
  'featured_card',
  'side_photo_card',
  'notice_list',
  'pastor_letter',
  'sermon_card',
  'sermons_list',
  'what_to_expect',
  'ways_to_give',
  'budget_update',
  'resource_list',
  'photo_gallery',
]);

export const CHURCH_SECTION_TEMPLATES: ChurchSectionTemplateDef[] = [
  // ── Events ────────────────────────────────────────────────────────────────
  {
    id: 'sec_dated_event_list',
    type: 'dated_event_list',
    category: 'events',
    label: 'Dated Event List',
    description: 'SEP 07 date tiles + PCO fill',
    defaultContent: {
      heading: 'Coming Up',
      items: [
        { id: 'ev1', date: 'Sep 7, 2026', title: 'Fall Kickoff Sunday', meta: '9:00 & 11:00 AM · Main Campus', url: '#', linkText: 'Details' },
        { id: 'ev2', date: 'Sep 14, 2026', title: 'Newcomer Lunch', meta: '12:15 PM · Fellowship Hall', url: '#', linkText: 'RSVP' },
        { id: 'ev3', date: 'Sep 20, 2026', title: 'Community Serve Day', meta: '8:30 AM · Check-in at Lobby', url: '#', linkText: 'Sign Up' },
      ],
    },
  },
  {
    id: 'sec_event_schedule',
    type: 'event_schedule',
    category: 'events',
    label: 'Event Schedule',
    description: 'Time-slotted itinerary',
    defaultContent: {
      eyebrow: 'SCHEDULE',
      heading: 'Sunday Morning Schedule',
      slots: [
        { id: 'sl1', time: '8:30 AM', title: 'Doors Open & Coffee', subtitle: 'Lobby & Courtyard' },
        { id: 'sl2', time: '9:00 AM', title: 'First Service & Kids Check-In', subtitle: 'Main Auditorium' },
        { id: 'sl3', time: '11:00 AM', title: 'Second Service', subtitle: 'Main Auditorium' },
      ],
    },
  },
  {
    id: 'sec_map_card',
    type: 'map_card',
    category: 'events',
    label: 'Location & Map',
    description: 'Address + Get directions link',
    defaultContent: {
      eyebrow: 'LOCATION',
      venueName: 'Main Campus',
      address: '123 Oak Street, Austin, TX 78701',
      notes: 'Free parking is available in the North Lot and behind the Youth Center.',
      ctaText: 'Get directions',
    },
  },

  // ── Announcements ─────────────────────────────────────────────────────────
  {
    id: 'sec_featured_card',
    type: 'featured_card',
    category: 'announcements',
    label: 'Featured Story',
    description: 'Hero image, headline & CTA',
    defaultContent: {
      eyebrow: 'THIS WEEK',
      title: 'Welcome to a New Season Together',
      body: 'We are kicking off small groups, kids ministries, and a brand-new Sunday teaching series. Take a quick look at what is ahead for your family.',
      imageUrl: '',
      buttonText: 'Learn More',
      buttonUrl: '#',
      buttonStyle: 'solid',
    },
  },
  {
    id: 'sec_side_photo_card',
    type: 'side_photo_card',
    category: 'announcements',
    label: 'Side Photo Card',
    description: 'Thumbnail left, details right',
    defaultContent: {
      eyebrow: 'MINISTRY SPOTLIGHT',
      title: 'Join a Fall Small Group',
      body: 'Groups meet in homes across the city every week for dinner, conversation, and prayer.',
      imageUrl: '',
      buttonText: 'Browse Groups',
      buttonUrl: '#',
      buttonStyle: 'tinted',
    },
  },
  {
    id: 'sec_notice_list',
    type: 'notice_list',
    category: 'announcements',
    label: 'Notice List',
    description: 'Scannable church updates',
    defaultContent: {
      heading: 'Quick Notes',
      items: [
        { id: 'n1', title: 'Childcare Available', body: 'Nursery and preschool rooms open 15 minutes before each service.', linkText: '', url: '' },
        { id: 'n2', title: 'Prayer Requests', body: 'Our elders and care team pray over every request received each Tuesday.', linkText: 'Share a request', url: '#' },
      ],
    },
  },
  {
    id: 'sec_pastor_letter',
    type: 'pastor_letter',
    category: 'announcements',
    label: "Pastor's Letter",
    description: 'Warm note with signature',
    defaultContent: {
      greeting: 'Hi {firstName},',
      body: 'Thank you for being part of our church family. As we head into this weekend, I am praying that you find rest, encouragement, and meaningful connection with the people around you.',
      signoff: 'With gratitude,',
      authorName: 'Pastor David',
      authorTitle: 'Lead Pastor',
      avatarUrl: '',
    },
  },

  // ── Sermons ───────────────────────────────────────────────────────────────
  {
    id: 'sec_sermon_card',
    type: 'sermon_card',
    category: 'sermons',
    label: 'Featured Sermon',
    description: 'YouTube video + speaker + CTA',
    defaultContent: {
      series: 'CURRENT SERIES',
      title: 'Finding Peace in a Hurried World',
      speaker: 'Pastor David',
      date: 'Sunday Message',
      summary: 'Missed Sunday or want to revisit the message? Watch the full sermon and share it with a friend.',
      videoUrl: '',
      thumbnailUrl: '',
      buttonText: 'Watch Message',
    },
  },
  {
    id: 'sec_sermons_list',
    type: 'sermons_list',
    category: 'sermons',
    label: 'Recent Sermons',
    description: 'Catch-up list from YouTube',
    defaultContent: {
      heading: 'Catch Up on Recent Messages',
      items: [
        { id: 's1', title: 'Week 3: Margin & Rest', meta: 'Last Sunday · 36 min', videoUrl: '#', thumbnailUrl: '' },
        { id: 's2', title: 'Week 2: Unhurried Love', meta: '2 weeks ago · 38 min', videoUrl: '#', thumbnailUrl: '' },
      ],
    },
  },

  // ── Plan a Visit ──────────────────────────────────────────────────────────
  {
    id: 'sec_what_to_expect',
    type: 'what_to_expect',
    category: 'visit',
    label: 'What to Expect',
    description: 'Times, parking, kids & dress',
    defaultContent: {
      heading: 'What to Expect on Sunday',
      subtitle: 'Here is everything you need to feel right at home on your first visit.',
      items: [
        { id: 'w1', icon: 'clock', label: 'Service Times', detail: 'Sundays at 9:00 AM & 11:00 AM (about 65 minutes).' },
        { id: 'w2', icon: 'car', label: 'Parking', detail: 'Reserved first-time guest spots right by the front doors.' },
        { id: 'w3', icon: 'kids', label: 'Kids Ministry', detail: 'Safe, fun, age-specific rooms for nursery through 5th grade.' },
        { id: 'w4', icon: 'coffee', label: 'What to Wear', detail: 'Come as you are—most people wear jeans and a casual shirt.' },
      ],
    },
  },

  // ── Giving ────────────────────────────────────────────────────────────────
  {
    id: 'sec_ways_to_give',
    type: 'ways_to_give',
    category: 'giving',
    label: 'Ways to Give',
    description: 'Online, text & in-person options',
    defaultContent: {
      heading: 'Ways to Give',
      subtitle: 'Thank you for your generosity—every gift fuels local ministry and global missions.',
      options: [
        { id: 'g1', title: 'Give Online', detail: 'Fast, secure one-time or recurring giving.', url: '#', linkText: 'Give Online' },
        { id: 'g2', title: 'In Person', detail: 'Giving boxes are located at the back of the auditorium on Sundays.', url: '', linkText: '' },
        { id: 'g3', title: 'By Mail', detail: 'Make checks payable to your church and mail to our church office.', url: '', linkText: '' },
      ],
    },
  },
  {
    id: 'sec_budget_update',
    type: 'budget_update',
    category: 'giving',
    label: 'Budget Update',
    description: 'Visual generosity progress bar',
    defaultContent: {
      eyebrow: 'GENEROSITY UPDATE',
      heading: 'Year-to-Date Giving',
      currentAmount: 412500,
      goalAmount: 500000,
      note: 'Thank you for helping us stay ahead of our annual ministry budget.',
      buttonText: 'Give Online',
      buttonUrl: '#',
    },
  },

  // ── Resources ─────────────────────────────────────────────────────────────
  {
    id: 'sec_resource_list',
    type: 'resource_list',
    category: 'resources',
    label: 'Resources & Links',
    description: 'Set list, guides, app & books',
    defaultContent: {
      heading: 'Helpful Resources',
      items: [
        { id: 'r1', badge: 'PLAYLIST', title: 'Sunday Worship Set List', subtitle: 'Listen on Spotify before Sunday morning', url: '#', linkText: 'Listen' },
        { id: 'r2', badge: 'GUIDE', title: 'Small Group Discussion Guide', subtitle: 'PDF notes & scripture questions for this week', url: '#', linkText: 'Download' },
      ],
    },
  },

  // ── Photos ────────────────────────────────────────────────────────────────
  {
    id: 'sec_photo_gallery_2',
    type: 'photo_gallery',
    category: 'photos',
    label: '2-Photo Grid',
    description: 'Side-by-side photo highlight',
    defaultContent: {
      heading: 'Moments From Sunday',
      caption: 'So grateful for everyone who worshiped and served with us this week.',
      columns: 2,
      photos: [
        { id: 'p1', url: '', alt: 'Photo 1' },
        { id: 'p2', url: '', alt: 'Photo 2' },
      ],
    },
  },
  {
    id: 'sec_photo_gallery_4',
    type: 'photo_gallery',
    category: 'photos',
    label: '4-Photo Grid',
    description: '2×2 photo recap collage',
    defaultContent: {
      heading: 'Community Highlights',
      caption: '',
      columns: 2,
      photos: [
        { id: 'p1', url: '', alt: 'Photo 1' },
        { id: 'p2', url: '', alt: 'Photo 2' },
        { id: 'p3', url: '', alt: 'Photo 3' },
        { id: 'p4', url: '', alt: 'Photo 4' },
      ],
    },
  },
];
