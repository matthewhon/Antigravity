import React, { useEffect, useState, useMemo } from 'react';
import { format, startOfMonth, endOfMonth, startOfWeek, endOfWeek, eachDayOfInterval, isSameMonth, isSameDay, addMonths, subMonths } from 'date-fns';
import { Calendar, Clock, MapPin, ExternalLink, Sparkles, ArrowRight } from 'lucide-react';
import { PledgeCampaignWidget } from './PledgeCampaignWidget';
import { EventsTableWidget } from './EventsTableWidget';
import { sanitizeHtml } from '../../services/sanitizeHtml';
import {
  AddToCalendarButtons,
  EVENT_ACCENT_THEMES,
  EventFallbackArtwork,
  EventFeaturedHero,
  EventFilterBar,
  EventWeeklyRhythm,
  formatEventDatePill,
  getMonthBuckets,
  getUniqueEventLocations,
  getUniqueEventTags,
} from './EventDirectoryControls';

const apiBaseUrl = process.env.NODE_ENV === 'production' 
  ? 'https://pastoralcare.barnabassoftware.com' 
  : 'http://localhost:8080';

export default function WidgetApp() {
  const params = new URLSearchParams(window.location.search);
  const type = params.get('type') || 'groups';
  const churchId = params.get('churchId');
  const theme = params.get('theme') || 'light';
  const layout = params.get('layout') || 'grid';
  const color = params.get('color') || 'indigo';
  const gridCols = params.get('gridCols') || '3';
  const groupType = params.get('groupType') || '';
  const showTags = params.get('showTags') !== 'false';
  const dateFilter = params.get('dateFilter') || 'future';
  const tagFilter = params.get('tagFilter') || '';
  const imageRatio = params.get('imageRatio') || '16:9';
  const autoHeight = params.get('autoHeight') === 'true';
  const iframeId = params.get('iframeId');
  const scale = params.get('scale') || '1';
  const maxItems = parseInt(params.get('maxItems') || '0', 10);
  const includeArchived = params.get('includeArchived') === 'true';
  const singleFormId = params.get('singleFormId') || '';  // legacy
  const visibleFormIdsRaw = params.get('visibleFormIds'); // null = param absent, '' = none selected
  const visibleFormIds = visibleFormIdsRaw === null
    ? null  // param not in URL → no filter, show all
    : visibleFormIdsRaw === ''
      ? new Set<string>()  // param present but empty → show nothing
      : new Set(visibleFormIdsRaw.split(',').map(s => s.trim()).filter(Boolean));

  // Single event specifics
  const eventId = params.get('eventId') || '';
  const eventSource = params.get('eventSource') || 'calendar';
  const eventStyle = params.get('eventStyle') || 'card';
  const ctaText = params.get('ctaText') || 'Register Now';
  const showCountdown = params.get('showCountdown') !== 'false';
  const showLocation = params.get('showLocation') !== 'false';

  // Events Table & Directory specifics (opt-in)
  const tableStyle = params.get('tableStyle') || 'clean';
  const tableHeaderStyle = params.get('tableHeaderStyle') || 'accent';
  const tableDensity = params.get('tableDensity') || 'comfortable';
  const tableRadius = params.get('tableRadius') || 'md';
  const tableDateFormat = params.get('tableDateFormat') || 'badge';
  const showTime = params.get('showTime') !== 'false';
  const showDescription = params.get('showDescription') === 'true';
  const showAction = params.get('showAction') !== 'false';
  const tableCtaText = params.get('tableCtaText') || 'Details';
  const tableTitle = params.get('tableTitle') || '';
  const showFilters = params.get('showFilters') === 'true';
  const openInModal = params.get('openInModal') === 'true';
  const showTagFilters = params.get('showTagFilters') === 'true';
  const showLocationFilters = params.get('showLocationFilters') === 'true';
  const showFeaturedHero = params.get('showFeaturedHero') === 'true';
  const allowViewSwitch = params.get('allowViewSwitch') === 'true';
  const showCalendarLink = params.get('showCalendarLink') === 'true';
  const showWeeklyRhythm = params.get('showWeeklyRhythm') === 'true';
  const weeklyRhythmText = params.get('weeklyRhythmText') || '';
  const planVisitUrl = params.get('planVisitUrl') || '';
  const posterCtaText = params.get('posterCtaText') || 'Register';
  const posterCtaAccent = params.get('posterCtaAccent') === 'true';

  // Pledge Campaign specifics
  const campaignId = params.get('campaignId') || '';
  const graphicStyle = (params.get('graphicStyle') as any) || undefined;
  const progressBasis = (params.get('progressBasis') as any) || undefined;
  const givingEmbedMode = (params.get('givingEmbedMode') || params.get('givingMode') as any) || undefined;
  const givingButtonText = params.get('givingButtonText') || params.get('givingBtnText') || undefined;
  const givingButtonUrl = params.get('givingButtonUrl') || params.get('givingUrl') || undefined;
  const showGivingButton = params.get('showGivingButton') === 'false' ? false : undefined;
  const pledgeButtonText = params.get('pledgeButtonText') || params.get('pledgeBtnText') || undefined;
  const allowOnlinePledging =
    params.get('allowOnlinePledging') === 'false' || params.get('allowPledges') === 'false'
      ? false
      : params.get('allowOnlinePledging') === 'true' || params.get('allowPledges') === 'true'
      ? true
      : undefined;
  const customButtonsParam = params.get('customButtons');
  const parsedCustomButtons = useMemo(() => {
    if (!customButtonsParam) return undefined;
    try {
      const parsed = JSON.parse(customButtonsParam);
      return Array.isArray(parsed) ? parsed : undefined;
    } catch {
      return undefined;
    }
  }, [customButtonsParam]);

  useEffect(() => {
    if (autoHeight && iframeId) {
      const reportHeight = () => {
        window.parent.postMessage({ 
          type: 'pco-widget-resize', 
          iframeId, 
          height: document.documentElement.scrollHeight 
        }, '*');
      };
      
      const observer = new ResizeObserver(reportHeight);
      observer.observe(document.body);
      
      // Delay initial report slightly to ensure images/fonts calculation
      setTimeout(reportHeight, 100);
      
      return () => observer.disconnect();
    }
  }, [autoHeight, iframeId]);
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;

    // Apply true proportional zoom to the entire DOM for the widget layout (scales images too)
    (html.style as any).zoom = parseFloat(scale);

    if (theme === 'dark') {
      html.classList.add('dark');
      body.classList.add('dark');
      html.style.colorScheme = 'dark';
    } else {
      html.classList.remove('dark');
      body.classList.remove('dark');
      html.style.colorScheme = 'light';
    }
  }, [theme, scale]);

  if (!churchId) {
    return <div className="p-4 text-center text-slate-500">Error: Missing churchId parameter.</div>;
  }

  return (
    <div className={`min-h-screen bg-transparent p-4 font-sans ${theme === 'dark' ? 'text-slate-200' : 'text-slate-800'}`}>
      {type === 'groups' && <GroupsWidget churchId={churchId} layout={layout} color={color} gridCols={gridCols} groupType={groupType} showTags={showTags} imageRatio={imageRatio} maxItems={maxItems} showFilters={showFilters} />}
      {type === 'registrations' && <RegistrationsWidget churchId={churchId} layout={layout} color={color} gridCols={gridCols} dateFilter={dateFilter} tagFilter={tagFilter} imageRatio={imageRatio} maxItems={maxItems} includeArchived={includeArchived} showFilters={showFilters} />}
      {(type === 'events' || type === 'calendar') && (
        <EventsWidget
          churchId={churchId}
          layout={layout}
          color={color}
          gridCols={gridCols}
          imageRatio={imageRatio}
          maxItems={maxItems}
          tagFilter={tagFilter}
          showFilters={showFilters}
          showTagFilters={showTagFilters}
          showLocationFilters={showLocationFilters}
          showFeaturedHero={showFeaturedHero}
          allowViewSwitch={allowViewSwitch}
          showCalendarLink={showCalendarLink}
          showWeeklyRhythm={showWeeklyRhythm}
          weeklyRhythmText={weeklyRhythmText}
          planVisitUrl={planVisitUrl}
          posterCtaText={posterCtaText}
          posterCtaAccent={posterCtaAccent}
        />
      )}
      {type === 'events_table' && (
        <EventsTableWidget
          churchId={churchId}
          color={color}
          maxItems={maxItems}
          eventSource={eventSource}
          tableStyle={tableStyle}
          tableHeaderStyle={tableHeaderStyle}
          tableDensity={tableDensity}
          tableRadius={tableRadius}
          tableDateFormat={tableDateFormat}
          showTime={showTime}
          showLocation={showLocation}
          showDescription={showDescription}
          showAction={showAction}
          tableCtaText={tableCtaText}
          tableTitle={tableTitle}
          tagFilter={tagFilter}
          showFilters={showFilters}
          showTagFilters={showTagFilters}
          showLocationFilters={showLocationFilters}
          showFeaturedHero={showFeaturedHero}
          showCalendarLink={showCalendarLink}
          showWeeklyRhythm={showWeeklyRhythm}
          weeklyRhythmText={weeklyRhythmText}
          planVisitUrl={planVisitUrl}
        />
      )}
      {type === 'single_event' && (
        <SingleEventWidget 
          churchId={churchId} 
          eventId={eventId} 
          eventSource={eventSource} 
          eventStyle={eventStyle} 
          color={color} 
          ctaText={ctaText} 
          showCountdown={showCountdown} 
          showLocation={showLocation} 
          imageRatio={imageRatio}
        />
      )}
      {type === 'forms' && <FormsWidget churchId={churchId} layout={layout} color={color} gridCols={gridCols} maxItems={maxItems} singleFormId={singleFormId} visibleFormIds={visibleFormIds} showFilters={showFilters} openInModal={openInModal} />}
      {(type === 'pledge_campaign' || type === 'pledges') && (
        <PledgeCampaignWidget 
          churchId={churchId}
          campaignId={campaignId}
          graphicStyle={graphicStyle}
          progressBasis={progressBasis}
          color={params.get('color') || undefined}
          theme={params.get('theme') || undefined}
          givingEmbedMode={givingEmbedMode}
          showGivingButton={showGivingButton}
          givingButtonText={givingButtonText}
          givingButtonUrl={givingButtonUrl}
          pledgeButtonText={pledgeButtonText}
          allowOnlinePledging={allowOnlinePledging}
          customButtons={parsedCustomButtons}
          scale={scale}
        />
      )}
    </div>
  );
}

function getGridClass(layout: string, gridCols: string) {
  if (layout === 'list') return 'grid-cols-1';
  switch (gridCols) {
    case '2': return 'grid-cols-1 sm:grid-cols-2';
    case '3': return 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3';
    case '4': return 'grid-cols-1 sm:grid-cols-2 md:grid-cols-4';
    default: return 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3';
  }
}

function GroupsWidget({ churchId, layout, color, gridCols, groupType, showTags, imageRatio, maxItems, showFilters = false }: any) {
  const [groups, setGroups] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState('');

  useEffect(() => {
    const queryStr = window.location.search.includes('refresh=true') ? '?refresh=true' : '';
    fetch(`${apiBaseUrl}/api/public/groups/${churchId}${queryStr}`)
      .then(r => r.json().then(data => ({ status: r.status, ok: r.ok, data })))
      .then(({ ok, data }) => {
        if (!ok || data.error) throw new Error(data.error || 'Failed to fetch groups');
        setGroups(Array.isArray(data) ? data : []);
        setLoading(false);
      })
      .catch((e) => {
        setError(e.message);
        setLoading(false);
      });
  }, [churchId]);

  const preFilteredGroups = useMemo(() => {
    if (!groupType) return groups;
    return groups.filter(g => g.groupTypeName?.toLowerCase().includes(groupType.toLowerCase()));
  }, [groups, groupType]);

  const groupTypes = useMemo(() => {
    const set = new Set<string>();
    for (const g of preFilteredGroups) {
      if (g.groupTypeName) set.add(g.groupTypeName);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [preFilteredGroups]);

  const filteredGroups = useMemo(() => {
    let result = preFilteredGroups;
    if (showFilters) {
      if (selectedType) {
        result = result.filter(g => g.groupTypeName === selectedType);
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        result = result.filter(g =>
          g.name?.toLowerCase().includes(q) ||
          g.groupTypeName?.toLowerCase().includes(q) ||
          g.schedule?.toLowerCase().includes(q) ||
          g.description?.toLowerCase().includes(q)
        );
      }
    }
    if (maxItems > 0) result = result.slice(0, maxItems);
    return result;
  }, [preFilteredGroups, showFilters, selectedType, searchQuery, maxItems]);

  if (loading) return <div className="text-center p-8 animate-pulse text-slate-400">Loading Groups...</div>;
  if (error) return <div className="text-center p-8 text-rose-500 border-2 border-dashed border-rose-200 dark:border-rose-900/30 rounded-xl bg-rose-50 dark:bg-rose-900/10"><strong>Connection Error:</strong> {error}. <br/>Please ensure Planning Center is securely connected with the required permissions.</div>;

  if (!preFilteredGroups.length) return <div className="text-center p-8 text-slate-400 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-xl">No groups found matching your criteria.</div>;

  const accentTheme = EVENT_ACCENT_THEMES[color] || EVENT_ACCENT_THEMES.indigo;

  return (
    <div>
      {showFilters && (
        <div className="mb-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
          {groupTypes.length > 1 && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSelectedType('')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition ${
                  !selectedType
                    ? accentTheme.pillActive
                    : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                }`}
              >
                All Groups ({preFilteredGroups.length})
              </button>
              {groupTypes.map(gt => (
                <button
                  key={gt}
                  type="button"
                  onClick={() => setSelectedType(selectedType === gt ? '' : gt)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition ${
                    selectedType === gt
                      ? accentTheme.pillActive
                      : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                  }`}
                >
                  {gt}
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <input
              type="search"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search groups by name, type, or schedule..."
              className={`w-full max-w-md px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 ${accentTheme.ringFocus}`}
            />
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Showing {filteredGroups.length} {filteredGroups.length === 1 ? 'group' : 'groups'}.
            </span>
          </div>
        </div>
      )}

      {!filteredGroups.length ? (
        <div className="text-center p-8 text-slate-400 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-xl">No groups found matching your search.</div>
      ) : (
        <div className={`grid gap-4 ${getGridClass(layout, gridCols)}`}>
          {filteredGroups.map(g => (
            <div key={g.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm hover:shadow-md transition flex flex-col">
              <div className={`w-full ${imageRatio === '1:1' ? 'aspect-square' : 'aspect-video'} bg-slate-50 dark:bg-slate-950 border-b border-slate-100 dark:border-slate-800`}>
                {g.headerImage ? (
                  <img src={g.headerImage} alt={g.name} className="w-full h-full object-cover" />
                ) : (
                  <EventFallbackArtwork color={color} />
                )}
              </div>
              <div className="p-5 flex-1 flex flex-col">
                <h3 className="font-bold text-lg text-slate-900 dark:text-slate-100 mb-1">{g.name || 'Unnamed Group'}</h3>
                <div className="flex flex-wrap gap-1.5 mb-2.5">
                  {showTags && g.groupTypeName && (
                    <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-500">
                      {g.groupTypeName}
                    </span>
                  )}
                  {g.locationTypePreference && (
                    <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${accentTheme.badgeBg} ${accentTheme.badgeText}`}>
                      {g.locationTypePreference === 'virtual' ? 'Online' : g.locationTypePreference === 'physical' ? 'In Person' : g.locationTypePreference}
                    </span>
                  )}
                </div>
                {g.schedule && (
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                    <Clock size={12} className="shrink-0 opacity-75" />
                    <span className="truncate">{g.schedule}</span>
                  </div>
                )}
                <p className="text-sm text-slate-600 dark:text-slate-400 line-clamp-2">{g.description?.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ') || 'No description provided.'}</p>
                {g.publicUrl && (
                  <div className="mt-auto pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end">
                    <a href={g.publicUrl} target="_blank" rel="noreferrer" className={`text-sm font-semibold tracking-wide transition ${accentTheme.link}`}>
                      Join →
                    </a>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RegistrationsWidget({ churchId, layout, color, gridCols, dateFilter, tagFilter, imageRatio, maxItems, includeArchived, showFilters = false }: any) {
  const [events, setEvents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<any>(null);
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  useEffect(() => {
    const queryParams = new URLSearchParams();
    if (window.location.search.includes('refresh=true')) queryParams.append('refresh', 'true');
    if (includeArchived) queryParams.append('includeArchived', 'true');
    const queryStr = queryParams.toString() ? `?${queryParams.toString()}` : '';
    fetch(`${apiBaseUrl}/api/public/registrations/${churchId}${queryStr}`)
      .then(r => r.json().then(data => ({ status: r.status, ok: r.ok, data })))
      .then(({ ok, data }) => {
        if (!ok || data.error) throw new Error(data.error || 'Failed to fetch registrations');
        setEvents(Array.isArray(data) ? data : []);
        setLoading(false);
      })
      .catch((e) => {
        setError(e.message);
        setLoading(false);
      });
  }, [churchId]);

  const preFilteredEvents = useMemo(() => {
    let result = events;

    // Date Filter
    if (dateFilter === 'future') {
      const today = new Date();
      result = result.filter(e => {
        if (!e.startsAt) return true;
        return new Date(e.startsAt) >= today;
      });
    } else if (dateFilter === 'month') {
      const start = startOfMonth(new Date());
      const end = endOfMonth(new Date());
      result = result.filter(e => {
        if (!e.startsAt) return false;
        const d = new Date(e.startsAt);
        return d >= start && d <= end;
      });
    }

    // Tag / Name Filter
    if (tagFilter) {
      const lowerTag = tagFilter.toLowerCase();
      result = result.filter(e => 
        e.name?.toLowerCase().includes(lowerTag) || 
        e.description?.toLowerCase().includes(lowerTag)
      );
    }
    return result;
  }, [events, dateFilter, tagFilter]);

  const monthBuckets = useMemo(() => getMonthBuckets(preFilteredEvents), [preFilteredEvents]);

  const filteredEvents = useMemo(() => {
    let result = preFilteredEvents;
    if (showFilters) {
      if (selectedMonth !== 'all') {
        result = result.filter(e => e.startsAt && format(new Date(e.startsAt), 'yyyy-MM') === selectedMonth);
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        result = result.filter(e =>
          e.name?.toLowerCase().includes(q) ||
          e.location?.toLowerCase().includes(q) ||
          e.description?.toLowerCase().includes(q)
        );
      }
    }
    if (maxItems > 0) result = result.slice(0, maxItems);
    return result;
  }, [preFilteredEvents, showFilters, selectedMonth, searchQuery, maxItems]);

  if (loading) return <div className="text-center p-8 animate-pulse text-slate-400">Loading Registrations...</div>;
  if (error) return <div className="text-center p-8 text-rose-500 border-2 border-dashed border-rose-200 dark:border-rose-900/30 rounded-xl bg-rose-50 dark:bg-rose-900/10"><strong>Connection Error:</strong> {error}. <br/>Please ensure Planning Center is securely connected with the required permissions.</div>;

  if (!preFilteredEvents.length) return <div className="text-center p-8 text-slate-400 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-xl">No signups match your criteria.</div>;

  const accentTheme = EVENT_ACCENT_THEMES[color] || EVENT_ACCENT_THEMES.indigo;

  if (selectedEvent) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm animate-in fade-in zoom-in-95 duration-200">
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50 dark:bg-slate-950">
            <button 
               onClick={() => setSelectedEvent(null)}
               className="text-sm font-bold text-slate-500 hover:text-slate-900 dark:hover:text-white transition flex items-center gap-2"
            >
               ← Back to List
            </button>
        </div>
        {selectedEvent.logoUrl ? (
          <img src={selectedEvent.logoUrl} alt={selectedEvent.name} className="w-full h-64 object-cover border-b border-slate-100 dark:border-slate-800" />
        ) : (
          <div className="w-full h-44 border-b border-slate-100 dark:border-slate-800">
            <EventFallbackArtwork color={color} />
          </div>
        )}
        <div className="p-6">
            <h2 className="text-2xl font-black text-slate-900 dark:text-white mb-2">{selectedEvent.name}</h2>
            <div className="text-sm text-slate-600 dark:text-slate-400 mb-6 flex flex-wrap items-center gap-4">
                 {selectedEvent.startsAt && <span className="font-medium">{new Date(selectedEvent.startsAt).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>}
                 {selectedEvent.location && <span className="font-medium text-slate-500">{selectedEvent.location}</span>}
            </div>
            {selectedEvent.description && (
                <div className="prose dark:prose-invert max-w-none text-sm mb-8 text-slate-600 dark:text-slate-400 leading-relaxed" dangerouslySetInnerHTML={{ __html: sanitizeHtml(selectedEvent.description) }} />
            )}
            
            {selectedEvent.publicUrl && (
              <a href={selectedEvent.publicUrl} target="_blank" rel="noreferrer" className={`block w-full text-center px-6 py-4 rounded-xl text-lg font-black transition shadow-lg hover:shadow-xl hover:-translate-y-0.5 ${accentTheme.button}`}>
                 Register on Church Center
              </a>
            )}
            <AddToCalendarButtons event={selectedEvent} />
        </div>
      </div>
    );
  }

  const filterBarEl = showFilters ? (
    <EventFilterBar
      color={color}
      totalCount={preFilteredEvents.length}
      filteredCount={filteredEvents.length}
      monthBuckets={monthBuckets}
      selectedMonth={selectedMonth}
      onSelectMonth={setSelectedMonth}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      tags={[]}
      showTagFilters={false}
      selectedTag=""
      onSelectTag={() => {}}
    />
  ) : null;

  if (!filteredEvents.length) {
    return (
      <div>
        {filterBarEl}
        <div className="text-center p-8 text-slate-400 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-xl">No signups match your criteria.</div>
      </div>
    );
  }

  if (layout === 'simplified_list') {
    return (
      <div>
        {filterBarEl}
        <div className="space-y-3">
          {filteredEvents.map(e => (
             <div 
               key={e.id} 
               onClick={() => setSelectedEvent(e)}
               className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 cursor-pointer ${accentTheme.hoverBorder} transition flex flex-col sm:flex-row sm:items-center justify-between gap-4 group shadow-sm hover:shadow-md`}
             >
               <div>
                  <h3 className={`font-bold text-slate-900 dark:text-white ${accentTheme.groupHoverText} transition text-lg`}>{e.name}</h3>
                  {e.startsAt && (
                     <div className="text-sm text-slate-500 dark:text-slate-400 font-medium mt-1 flex items-center gap-2">
                         <span className="w-1.5 h-1.5 rounded-full bg-slate-300 dark:bg-slate-600" />
                         {new Date(e.startsAt).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}
                     </div>
                  )}
               </div>
               <button className={`shrink-0 px-5 py-2.5 rounded-xl text-sm font-bold ${accentTheme.button} group-hover:shadow-md transition whitespace-nowrap`}>
                  More Info
               </button>
             </div>
          ))}
        </div>
      </div>
    );
  }

  if (layout === 'list') {
    return (
      <div>
        {filterBarEl}
        <div className="space-y-4">
          {filteredEvents.map(e => (
            <div key={e.id} onClick={() => setSelectedEvent(e)} className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm hover:shadow-md transition flex flex-col sm:flex-row cursor-pointer group ${accentTheme.hoverBorder}`}>
              <div className={`sm:w-2/5 flex-shrink-0 bg-slate-50 dark:bg-slate-950 ${imageRatio === '1:1' ? 'aspect-square' : 'aspect-video sm:aspect-auto'}`}>
                {e.logoUrl ? (
                  <img src={e.logoUrl} alt={e.name} className="w-full h-full object-cover" />
                ) : (
                  <EventFallbackArtwork color={color} />
                )}
              </div>
              <div className="p-5 flex-1 flex flex-col">
                <h3 className={`font-bold text-lg text-slate-900 dark:text-slate-100 mb-1 ${accentTheme.groupHoverText} transition`}>{e.name || 'Unnamed Event'}</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 line-clamp-3 mb-4">{e.description?.replace(/<[^>]+>/g, '').replace(/&amp;nbsp;|&nbsp;/g, ' ').trim() || 'No description provided.'}</p>
                <div className="mt-auto pt-4 flex items-center justify-between border-t border-slate-100 dark:border-slate-800">
                  <span className="text-xs text-slate-500 font-bold uppercase tracking-wide">{e.startsAt ? new Date(e.startsAt).toLocaleDateString() : ''}</span>
                  <span className={`text-sm font-bold ${accentTheme.link}`}>Details →</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      {filterBarEl}
      <div className={`grid gap-4 ${getGridClass(layout, gridCols)}`}>
        {filteredEvents.map(e => (
          <div key={e.id} onClick={() => setSelectedEvent(e)} className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm hover:shadow-md transition cursor-pointer group ${accentTheme.hoverBorder} flex flex-col`}>
            <div className={`w-full ${imageRatio === '1:1' ? 'aspect-square' : 'aspect-video'} bg-slate-50 dark:bg-slate-950 border-b border-slate-100 dark:border-slate-800`}>
              {e.logoUrl ? (
                <img src={e.logoUrl} alt={e.name} className="w-full h-full object-cover" />
              ) : (
                <EventFallbackArtwork color={color} />
              )}
            </div>
            <div className="p-5 flex-1 flex flex-col">
              <h3 className={`font-bold text-lg text-slate-900 dark:text-slate-100 mb-1 ${accentTheme.groupHoverText} transition`}>{e.name || 'Unnamed Event'}</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 line-clamp-2">{e.description?.replace(/<[^>]+>/g, '').replace(/&amp;nbsp;|&nbsp;/g, ' ').trim() || 'No description provided.'}</p>
              <div className="mt-auto pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <span className="text-xs text-slate-500 font-bold uppercase tracking-wide">{e.startsAt ? new Date(e.startsAt).toLocaleDateString() : ''}</span>
                <span className={`px-4 py-1.5 rounded-lg text-xs font-bold ${accentTheme.button} transition`}>
                  Details
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function EventsWidget({
  churchId,
  layout,
  color,
  gridCols,
  imageRatio,
  maxItems,
  tagFilter = '',
  showFilters = false,
  showTagFilters = false,
  showLocationFilters = false,
  showFeaturedHero = false,
  allowViewSwitch = false,
  showCalendarLink = false,
  showWeeklyRhythm = false,
  weeklyRhythmText = '',
  planVisitUrl = '',
  posterCtaText = 'Register',
  posterCtaAccent = false,
}: any) {
  const [events, setEvents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedEvent, setSelectedEvent] = useState<any>(null);
  const [activeLayout, setActiveLayout] = useState<string>(layout || 'grid');
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [selectedLocation, setSelectedLocation] = useState<string>('');

  useEffect(() => {
    setActiveLayout(layout || 'grid');
  }, [layout]);

  useEffect(() => {
    const queryStr = window.location.search.includes('refresh=true') ? '?refresh=true' : '';
    fetch(`${apiBaseUrl}/api/public/events/${churchId}${queryStr}`)
      .then(r => r.json().then(data => ({ status: r.status, ok: r.ok, data })))
      .then(({ ok, data }) => {
        if (!ok || data.error) throw new Error(data.error || 'Failed to fetch events');
        setEvents(Array.isArray(data) ? data : []);
        setLoading(false);
      })
      .catch((e) => {
        setError(e.message);
        setLoading(false);
      });
  }, [churchId]);

  const preFilteredEvents = useMemo(() => {
    const lowerPreTag = tagFilter.trim().toLowerCase();
    if (!lowerPreTag) return events;
    return events.filter(e =>
      (Array.isArray(e.tags) && e.tags.some((t: string) => t.toLowerCase().includes(lowerPreTag))) ||
      e.name?.toLowerCase().includes(lowerPreTag) ||
      e.description?.toLowerCase().includes(lowerPreTag)
    );
  }, [events, tagFilter]);

  const monthBuckets = useMemo(() => getMonthBuckets(preFilteredEvents), [preFilteredEvents]);
  const uniqueTags = useMemo(() => getUniqueEventTags(preFilteredEvents), [preFilteredEvents]);
  const uniqueLocations = useMemo(() => getUniqueEventLocations(preFilteredEvents), [preFilteredEvents]);

  const featuredEvent = useMemo(() => {
    if (!showFeaturedHero || !preFilteredEvents.length) return null;
    return preFilteredEvents.find(e => e.featured) || preFilteredEvents[0];
  }, [showFeaturedHero, preFilteredEvents]);

  const filteredEvents = useMemo(() => {
    let result = preFilteredEvents;
    if (showFilters && activeLayout !== 'month') {
      if (selectedMonth !== 'all') {
        result = result.filter(e => e.startsAt && format(new Date(e.startsAt), 'yyyy-MM') === selectedMonth);
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        result = result.filter(e =>
          e.name?.toLowerCase().includes(q) ||
          e.location?.toLowerCase().includes(q) ||
          (Array.isArray(e.tags) && e.tags.some((t: string) => t.toLowerCase().includes(q)))
        );
      }
      if (showTagFilters && selectedTag) {
        result = result.filter(e => Array.isArray(e.tags) && e.tags.includes(selectedTag));
      }
      if (showLocationFilters && selectedLocation) {
        result = result.filter(e => e.location?.trim() === selectedLocation);
      }
    }
    if (maxItems > 0 && activeLayout !== 'month') {
      result = result.slice(0, maxItems);
    }
    return result;
  }, [preFilteredEvents, showFilters, showTagFilters, showLocationFilters, selectedMonth, searchQuery, selectedTag, selectedLocation, maxItems, activeLayout]);

  if (loading) return <div className="text-center p-8 animate-pulse text-slate-400">Loading Events...</div>;
  if (error) return <div className="text-center p-8 text-rose-500 border-2 border-dashed border-rose-200 dark:border-rose-900/30 rounded-xl bg-rose-50 dark:bg-rose-900/10"><strong>Connection Error:</strong> {error}. <br/>Please ensure Planning Center is securely connected with the required permissions.</div>;
  if (!preFilteredEvents.length) return <div className="text-center p-8 text-slate-400 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-xl">No events available.</div>;

  const accentTheme = EVENT_ACCENT_THEMES[color] || EVENT_ACCENT_THEMES.indigo;
  const calendarUrl = preFilteredEvents[0]?.churchCenterCalendarUrl || null;

  const viewSwitcherEl = allowViewSwitch ? (
    <div className="mb-4 flex flex-wrap items-center justify-end gap-1.5">
      {[
        { id: 'poster', label: 'Poster' },
        { id: 'grid', label: 'Tiles' },
        { id: 'table', label: 'Table' },
        { id: 'month', label: 'Month' },
      ].map(v => (
        <button
          key={v.id}
          type="button"
          onClick={() => setActiveLayout(v.id)}
          className={`px-3 py-1 rounded-full text-xs font-bold border transition ${
            activeLayout === v.id
              ? accentTheme.pillActive
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-300'
          }`}
        >
          {v.label}
        </button>
      ))}
    </div>
  ) : null;

  const eventDetailModal = selectedEvent ? (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md max-h-[90vh] overflow-y-auto shadow-2xl relative">
        <button onClick={() => setSelectedEvent(null)} className="absolute top-4 right-4 w-8 h-8 flex items-center justify-center rounded-full bg-white dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white transition shadow-sm border border-slate-200 dark:border-slate-700">✕</button>
        {selectedEvent.imageUrl && <img src={selectedEvent.imageUrl} alt={selectedEvent.name} className="w-full h-48 object-cover rounded-t-2xl" />}
        <div className="p-6 pt-8">
          <h3 className="text-xl font-black text-slate-900 dark:text-white mb-2">{selectedEvent.name}</h3>
          <div className="text-sm font-medium text-slate-500 mb-4">
            {selectedEvent.startsAt ? format(new Date(selectedEvent.startsAt), 'EEEE, MMMM d, yyyy h:mm a') : 'Time TBD'}
            {selectedEvent.location && <span className="block mt-1">{selectedEvent.location}</span>}
          </div>
          {selectedEvent.description && (
            <div className="prose dark:prose-invert prose-sm max-w-none text-slate-600 dark:text-slate-400 mb-6" dangerouslySetInnerHTML={{ __html: sanitizeHtml(selectedEvent.description) }} />
          )}
          {(selectedEvent.registrationUrl || selectedEvent.publicUrl) && (
            <a href={selectedEvent.registrationUrl || selectedEvent.publicUrl} target="_blank" rel="noreferrer" className={`block w-full text-center px-4 py-3 rounded-xl font-bold shadow-md transition ${accentTheme.button}`}>
              {selectedEvent.registrationUrl ? (posterCtaText || 'Register') : 'View Event Details'}
            </a>
          )}
          <AddToCalendarButtons event={selectedEvent} />
        </div>
      </div>
    </div>
  ) : null;

  const weeklyRhythmEl = showWeeklyRhythm ? (
    <EventWeeklyRhythm
      weeklyRhythmText={weeklyRhythmText}
      planVisitUrl={planVisitUrl}
      color={color}
    />
  ) : null;

  const calendarFooterEl = showCalendarLink && calendarUrl ? (
    <div className="mt-5 flex justify-end">
      <a href={calendarUrl} target="_blank" rel="noreferrer" className={`inline-flex items-center gap-1.5 text-xs font-bold transition ${accentTheme.link}`}>
        <span>Open the live calendar</span>
        <ExternalLink size={12} />
      </a>
    </div>
  ) : null;

  if (activeLayout === 'table') {
    return (
      <div>
        {viewSwitcherEl}
        <EventsTableWidget
          churchId={churchId}
          color={color}
          maxItems={maxItems}
          tagFilter={tagFilter}
          showFilters={showFilters}
          showTagFilters={showTagFilters}
          showLocationFilters={showLocationFilters}
          showFeaturedHero={showFeaturedHero}
          showCalendarLink={showCalendarLink}
          showWeeklyRhythm={showWeeklyRhythm}
          weeklyRhythmText={weeklyRhythmText}
          planVisitUrl={planVisitUrl}
        />
      </div>
    );
  }

  if (activeLayout === 'month') {
    const today = new Date();
    const start = startOfWeek(startOfMonth(currentDate));
    const end = endOfWeek(endOfMonth(currentDate));
    const days = eachDayOfInterval({ start, end });

    const handlePrevMonth = () => setCurrentDate(prev => subMonths(prev, 1));
    const handleNextMonth = () => setCurrentDate(prev => addMonths(prev, 1));
    const handleToday = () => setCurrentDate(new Date());

    return (
      <div>
        {showFeaturedHero && featuredEvent && (
          <EventFeaturedHero event={featuredEvent} color={color} onSelectEvent={setSelectedEvent} />
        )}
        {viewSwitcherEl}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50 dark:bg-slate-900/50">
             <h2 className="text-xl font-black text-slate-900 dark:text-white capitalize">{format(currentDate, 'MMMM yyyy')}</h2>
             <div className="flex gap-2">
               <button onClick={handlePrevMonth} className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-sm font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition shadow-sm">←</button>
               <button onClick={handleToday} className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-sm font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition shadow-sm">Today</button>
               <button onClick={handleNextMonth} className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-sm font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition shadow-sm">→</button>
             </div>
          </div>
          <div className="grid grid-cols-7 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
                  <div key={day} className="p-2 text-center">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">{day}</span>
                  </div>
              ))}
          </div>
          <div className="grid grid-cols-7 auto-rows-[minmax(80px,auto)]">
            {days.map(day => {
              const isCurrentMonth = isSameMonth(day, currentDate);
              const isToday = isSameDay(day, today);
              const dayEvents = preFilteredEvents.filter(e => e.startsAt && isSameDay(new Date(e.startsAt), day));

              return (
                <div 
                    key={day.toString()} 
                    className={`border-b border-r border-slate-100 dark:border-slate-800 p-1.5 transition-colors ${
                        !isCurrentMonth ? 'bg-slate-50/50 dark:bg-slate-900/50 opacity-50' : 'bg-white dark:bg-slate-900'
                    } ${isToday ? `bg-${color}-50/30 dark:bg-${color}-900/10` : ''}`}
                >
                    <div className={`text-xs font-bold w-6 h-6 flex items-center justify-center rounded-full mb-1 ${
                        isToday ? `bg-${color}-500 text-white` : 'text-slate-700 dark:text-slate-300'
                    }`}>
                        {format(day, 'd')}
                    </div>
                    <div className="space-y-2">
                        {dayEvents.map(event => (
                            <div 
                                key={event.id}
                                onClick={() => setSelectedEvent(event)}
                                className={`block rounded-lg overflow-hidden border border-slate-100 dark:border-slate-800 transition shadow-sm hover:shadow-md group flex flex-col cursor-pointer`}
                                title={event.name}
                            >
                                {dayEvents.length === 1 && event.imageUrl ? (
                                  <div className="w-full aspect-video bg-slate-100 dark:bg-slate-800 relative">
                                      <img src={event.imageUrl} alt={event.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                                      <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
                                      <div className="absolute bottom-0 left-0 right-0 p-1.5">
                                          <div className="text-[10px] font-bold text-white truncate drop-shadow-md">
                                              {format(new Date(event.startsAt), 'h:mm a')} {event.name}
                                          </div>
                                      </div>
                                  </div>
                                ) : (
                                  <div className={`px-1.5 py-1.5 truncate text-[10px] font-bold bg-${color}-50 text-${color}-800 dark:bg-${color}-900/20 dark:text-${color}-300 group-hover:bg-${color}-100 dark:group-hover:bg-${color}-900/40 transition`}>
                                      <span className="opacity-75 mr-1">{format(new Date(event.startsAt), 'h:mm a')}</span>
                                      {event.name}
                                  </div>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
              );
            })}
          </div>
        </div>
        {weeklyRhythmEl}
        {calendarFooterEl}
        {eventDetailModal}
      </div>
    );
  }

  if (activeLayout === 'poster') {
    return (
      <div>
        {showFeaturedHero && featuredEvent && (
          <EventFeaturedHero event={featuredEvent} color={color} onSelectEvent={setSelectedEvent} />
        )}
        {viewSwitcherEl}
        {showFilters && (
          <EventFilterBar
            color={color}
            totalCount={preFilteredEvents.length}
            filteredCount={filteredEvents.length}
            monthBuckets={monthBuckets}
            selectedMonth={selectedMonth}
            onSelectMonth={setSelectedMonth}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            tags={uniqueTags}
            showTagFilters={showTagFilters}
            selectedTag={selectedTag}
            onSelectTag={setSelectedTag}
            locations={uniqueLocations}
            showLocationFilters={showLocationFilters}
            selectedLocation={selectedLocation}
            onSelectLocation={setSelectedLocation}
          />
        )}

        {!filteredEvents.length ? (
          <div className="p-8 text-center text-slate-400 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
            No upcoming events match your current filters.
          </div>
        ) : (
          <div className={`grid gap-5 ${getGridClass('grid', gridCols)}`}>
            {filteredEvents.map(e => {
              const datePill = formatEventDatePill(e.startsAt, e.endsAt);
              const metaParts = [datePill];
              if (e.location) metaParts.push(e.location);

              return (
                <div
                  key={e.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm hover:shadow-md transition flex flex-col group"
                >
                  <div className={`relative w-full ${imageRatio === '1:1' ? 'aspect-square' : 'aspect-video'} bg-slate-100 dark:bg-slate-950 overflow-hidden`}>
                    {e.imageUrl ? (
                      <img src={e.imageUrl} alt={e.name} className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300" />
                    ) : (
                      <EventFallbackArtwork color={color} />
                    )}

                    {/* Top-left floating date pill */}
                    <span className="absolute top-3 left-3 px-3 py-1 rounded-full bg-white/95 dark:bg-slate-900/95 text-slate-900 dark:text-white text-xs font-bold shadow-sm backdrop-blur-xs">
                      {datePill}
                    </span>

                    {/* Top-right floating Register CTA if registrationUrl exists */}
                    {e.registrationUrl && (
                      <a
                        href={e.registrationUrl}
                        target="_blank"
                        rel="noreferrer"
                        className={`absolute top-3 right-3 px-3.5 py-1 rounded-full text-xs font-bold shadow-sm backdrop-blur-xs transition ${
                          posterCtaAccent
                            ? accentTheme.button
                            : 'bg-white/95 dark:bg-slate-900/95 text-slate-900 dark:text-white hover:bg-white dark:hover:bg-slate-800'
                        }`}
                      >
                        {posterCtaText || 'Register'}
                      </a>
                    )}
                  </div>

                  <div className="p-5 flex-grow flex flex-col justify-center text-center">
                    {e.publicUrl ? (
                      <a
                        href={e.publicUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-extrabold text-lg text-slate-900 dark:text-slate-100 hover:underline leading-snug mb-1.5"
                      >
                        {e.name || 'Unnamed Event'}
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSelectedEvent(e)}
                        className="font-extrabold text-lg text-slate-900 dark:text-slate-100 hover:underline leading-snug mb-1.5"
                      >
                        {e.name || 'Unnamed Event'}
                      </button>
                    )}
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {metaParts.join(' · ')}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {weeklyRhythmEl}
        {calendarFooterEl}
        {eventDetailModal}
      </div>
    );
  }

  return (
    <div>
      {showFeaturedHero && featuredEvent && (
        <EventFeaturedHero event={featuredEvent} color={color} onSelectEvent={setSelectedEvent} />
      )}
      {viewSwitcherEl}
      {showFilters && (
        <EventFilterBar
          color={color}
          totalCount={preFilteredEvents.length}
          filteredCount={filteredEvents.length}
          monthBuckets={monthBuckets}
          selectedMonth={selectedMonth}
          onSelectMonth={setSelectedMonth}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          tags={uniqueTags}
          showTagFilters={showTagFilters}
          selectedTag={selectedTag}
          onSelectTag={setSelectedTag}
          locations={uniqueLocations}
          showLocationFilters={showLocationFilters}
          selectedLocation={selectedLocation}
          onSelectLocation={setSelectedLocation}
        />
      )}

      {!filteredEvents.length ? (
        <div className="p-8 text-center text-slate-400 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
          No upcoming events match your current filters.
        </div>
      ) : (
        <div className={`grid gap-4 ${getGridClass(activeLayout, gridCols)}`}>
          {filteredEvents.map(e => (
            <div key={e.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm hover:shadow-md transition flex flex-col">
              {e.imageUrl && (
                 <div className={`w-full ${imageRatio === '1:1' ? 'aspect-square' : 'aspect-video'} bg-slate-50 dark:bg-slate-950 border-b border-slate-100 dark:border-slate-800`}>
                    <img src={e.imageUrl} alt={e.name} className="w-full h-full object-cover" />
                 </div>
              )}
              <div className="p-5 flex-grow flex flex-col">
                <h3 className="font-bold text-lg text-slate-900 dark:text-slate-100 mb-1">{e.name || 'Unnamed Event'}</h3>
                {(e.featured || e.recurring || e.repeats) && (
                    <div className="flex flex-wrap gap-2 mb-3">
                        {e.featured && <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">Featured</span>}
                        {(e.recurring || e.repeats) && <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">Recurring</span>}
                    </div>
                )}
                <div className="text-sm text-slate-600 dark:text-slate-400 mb-3 flex flex-wrap items-center gap-2">
                     {e.startsAt && <span className="font-medium whitespace-nowrap">{new Date(e.startsAt).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>}
                     {e.startsAt && e.location && <span className="w-1 h-1 flex-shrink-0 rounded-full bg-slate-300 dark:bg-slate-700"/>}
                     {e.location && <span className="truncate max-w-[200px]">{e.location}</span>}
                </div>
                {(e.registrationUrl || e.publicUrl) && (
                    <div className="mt-auto pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                        {e.publicUrl ? (
                          <a href={e.publicUrl} target="_blank" rel="noreferrer" className={`text-sm font-bold text-${color}-600 dark:text-${color}-400 hover:text-${color}-700 transition`}>More Info →</a>
                        ) : <span />}
                        {e.registrationUrl && (
                          <a href={e.registrationUrl} target="_blank" rel="noreferrer" className={`px-3 py-1 rounded-lg text-xs font-bold transition ${accentTheme.button}`}>Register</a>
                        )}
                    </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {weeklyRhythmEl}
      {calendarFooterEl}
      {eventDetailModal}
    </div>
  );
}

function FormsWidget({ churchId, layout, color, gridCols, maxItems, singleFormId, visibleFormIds, showFilters = false, openInModal = false }: any) {
  const [forms, setForms] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (!openInModal) return;
    if (document.querySelector('script[src="https://js.churchcenter.com/modal/v1"]')) return;
    const script = document.createElement('script');
    script.src = 'https://js.churchcenter.com/modal/v1';
    script.async = true;
    document.body.appendChild(script);
  }, [openInModal]);

  useEffect(() => {
    const queryStr = window.location.search.includes('refresh=true') ? '?refresh=true' : '';
    fetch(`${apiBaseUrl}/api/public/forms/${churchId}${queryStr}`)
      .then(r => r.json().then(data => ({ status: r.status, ok: r.ok, data })))
      .then(({ ok, data }) => {
        if (!ok || data.error) throw new Error(data.error || 'Failed to fetch forms');
        setForms(Array.isArray(data) ? data : []);
        setLoading(false);
      })
      .catch((e) => {
        setError(e.message);
        setLoading(false);
      });
  }, [churchId]);

  const preFilteredForms = useMemo(() => {
    let result = forms;
    // Support legacy singleFormId param
    if (singleFormId) {
      result = result.filter(f => f.id === singleFormId);
    } else if (visibleFormIds !== null) {
      // New multi-select: filter to only visible ones
      result = result.filter(f => (visibleFormIds as Set<string>).has(f.id));
    }
    return result;
  }, [forms, singleFormId, visibleFormIds]);

  const filteredForms = useMemo(() => {
    let result = preFilteredForms;
    if (showFilters && searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(f =>
        f.name?.toLowerCase().includes(q) ||
        f.description?.toLowerCase().includes(q)
      );
    }
    if (maxItems > 0 && !singleFormId) result = result.slice(0, maxItems);
    return result;
  }, [preFilteredForms, showFilters, searchQuery, maxItems, singleFormId]);

  if (loading) return <div className="text-center p-8 animate-pulse text-slate-400">Loading Forms...</div>;
  if (error) return <div className="text-center p-8 text-rose-500 border-2 border-dashed border-rose-200 dark:border-rose-900/30 rounded-xl bg-rose-50 dark:bg-rose-900/10"><strong>Connection Error:</strong> {error}. <br/>Please ensure Planning Center is securely connected with the required permissions.</div>;
  if (!preFilteredForms.length) return <div className="text-center p-8 text-slate-400 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-xl">No active forms available.</div>;

  const accentTheme = EVENT_ACCENT_THEMES[color] || EVENT_ACCENT_THEMES.indigo;

  const searchBarEl = showFilters ? (
    <div className="mb-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
      <input
        type="search"
        value={searchQuery}
        onChange={e => setSearchQuery(e.target.value)}
        placeholder="Search forms..."
        className={`w-full max-w-md px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 ${accentTheme.ringFocus}`}
      />
      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
        Showing {filteredForms.length} {filteredForms.length === 1 ? 'form' : 'forms'}.
      </span>
    </div>
  ) : null;

  if (!filteredForms.length) {
    return (
      <div>
        {searchBarEl}
        <div className="text-center p-8 text-slate-400 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-xl">No forms match your search.</div>
      </div>
    );
  }

  if (layout === 'list') {
    return (
      <div>
        {searchBarEl}
        <div className="space-y-4">
          {filteredForms.map(f => (
            <div key={f.id} className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm hover:shadow-md transition flex flex-col sm:flex-row group ${accentTheme.hoverBorder}`}>
              <div className="p-5 flex-1 flex flex-col">
                <h3 className={`font-bold text-lg text-slate-900 dark:text-slate-100 mb-1 ${accentTheme.groupHoverText} transition`}>{f.name || 'Unnamed Form'}</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 line-clamp-3 mb-4">{f.description?.replace(/<[^>]+>/g, '').replace(/&amp;nbsp;|&nbsp;/g, ' ').trim() || 'No description provided.'}</p>
                {f.publicUrl && (
                  <div className="mt-auto pt-4 flex items-center justify-end border-t border-slate-100 dark:border-slate-800">
                    <a
                      href={f.publicUrl}
                      target={openInModal ? undefined : '_blank'}
                      rel={openInModal ? undefined : 'noreferrer'}
                      data-open-in-church-center-modal={openInModal ? 'true' : undefined}
                      className={`text-sm font-bold transition ${accentTheme.link}`}
                    >
                      Fill Out Form →
                    </a>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      {searchBarEl}
      <div className={`grid gap-4 ${getGridClass(layout, gridCols)}`}>
        {filteredForms.map(f => (
          <div key={f.id} className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm hover:shadow-md transition flex flex-col group ${accentTheme.hoverBorder}`}>
            <div className="p-5 flex-1 flex flex-col">
              <h3 className={`font-bold text-lg text-slate-900 dark:text-slate-100 mb-1 ${accentTheme.groupHoverText} transition`}>{f.name || 'Unnamed Form'}</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 line-clamp-2">{f.description?.replace(/<[^>]+>/g, '').replace(/&amp;nbsp;|&nbsp;/g, ' ').trim() || 'No description provided.'}</p>
              {f.publicUrl && (
                <div className="mt-auto pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end">
                  <a
                    href={f.publicUrl}
                    target={openInModal ? undefined : '_blank'}
                    rel={openInModal ? undefined : 'noreferrer'}
                    data-open-in-church-center-modal={openInModal ? 'true' : undefined}
                    className={`px-4 py-1.5 rounded-lg text-xs font-bold transition ${accentTheme.button}`}
                  >
                    Start
                  </a>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function SingleEventWidget({ 
  churchId, 
  eventId, 
  eventSource, 
  eventStyle, 
  color, 
  ctaText, 
  showCountdown, 
  showLocation,
  imageRatio 
}: any) {
  const [event, setEvent] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [timeLeft, setTimeLeft] = useState<{ days: number; hours: number; minutes: number; seconds: number } | null>(null);

  useEffect(() => {
    const fetchData = async () => {
      try {
        let activeEventId = eventId;
        let activeEventSource = eventSource;

        if (eventId === 'dynamic') {
          const featRes = await fetch(`${apiBaseUrl}/api/public/featured-event/${churchId}`);
          if (featRes.ok) {
            const featData = await featRes.json();
            if (featData.eventId) {
              activeEventId = featData.eventId;
              activeEventSource = featData.eventSource || 'calendar';
            }
          }
        }

        const endpoint = activeEventSource === 'registrations' ? 'registrations' : 'events';
        const queryStr = window.location.search.includes('refresh=true') ? '?refresh=true' : '';
        const res = await fetch(`${apiBaseUrl}/api/public/${endpoint}/${churchId}${queryStr}`);
        const data = await res.json();
        
        if (!res.ok || data.error) throw new Error(data.error || 'Failed to fetch event');
        
        const list = Array.isArray(data) ? data : [];
        const found = activeEventId && activeEventId !== 'dynamic' ? list.find((e: any) => String(e.id) === String(activeEventId)) : list[0];
        setEvent(found || list[0] || null);
        setLoading(false);
      } catch (e: any) {
        setError(e.message);
        setLoading(false);
      }
    };

    fetchData();
  }, [churchId, eventId, eventSource]);

  // Live countdown timer calculation
  useEffect(() => {
    if (!event?.startsAt || !showCountdown) return;

    const calculateTime = () => {
      const target = new Date(event.startsAt).getTime();
      const now = new Date().getTime();
      const diff = target - now;

      if (diff <= 0) {
        setTimeLeft(null);
        return;
      }

      const days = Math.floor(diff / (1000 * 60 * 60 * 24));
      const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      const seconds = Math.floor((diff % (1000 * 60)) / 1000);
      setTimeLeft({ days, hours, minutes, seconds });
    };

    calculateTime();
    const interval = setInterval(calculateTime, 1000);
    return () => clearInterval(interval);
  }, [event?.startsAt, showCountdown]);

  const COLOR_THEMES: Record<string, { bg: string; hoverBg: string; text: string; ring: string; badge: string }> = {
    indigo: { bg: 'bg-indigo-600', hoverBg: 'hover:bg-indigo-700', text: 'text-indigo-600 dark:text-indigo-400', ring: 'ring-indigo-500', badge: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800' },
    blue: { bg: 'bg-blue-600', hoverBg: 'hover:bg-blue-700', text: 'text-blue-600 dark:text-blue-400', ring: 'ring-blue-500', badge: 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800' },
    emerald: { bg: 'bg-emerald-600', hoverBg: 'hover:bg-emerald-700', text: 'text-emerald-600 dark:text-emerald-400', ring: 'ring-emerald-500', badge: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800' },
    amber: { bg: 'bg-amber-600', hoverBg: 'hover:bg-amber-700', text: 'text-amber-600 dark:text-amber-400', ring: 'ring-amber-500', badge: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800' },
    red: { bg: 'bg-red-600', hoverBg: 'hover:bg-red-700', text: 'text-red-600 dark:text-red-400', ring: 'ring-red-500', badge: 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800' },
    violet: { bg: 'bg-violet-600', hoverBg: 'hover:bg-violet-700', text: 'text-violet-600 dark:text-violet-400', ring: 'ring-violet-500', badge: 'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800' },
    fuchsia: { bg: 'bg-fuchsia-600', hoverBg: 'hover:bg-fuchsia-700', text: 'text-fuchsia-600 dark:text-fuchsia-400', ring: 'ring-fuchsia-500', badge: 'bg-fuchsia-500/10 text-fuchsia-700 dark:text-fuchsia-300 border-fuchsia-200 dark:border-fuchsia-800' },
    rose: { bg: 'bg-rose-600', hoverBg: 'hover:bg-rose-700', text: 'text-rose-600 dark:text-rose-400', ring: 'ring-rose-500', badge: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800' },
  };

  const activeTheme = COLOR_THEMES[color] || COLOR_THEMES.indigo;

  if (loading) return <div className="text-center p-8 animate-pulse text-slate-400">Loading Featured Event...</div>;
  if (error) return <div className="text-center p-8 text-rose-500 border-2 border-dashed border-rose-200 dark:border-rose-900/30 rounded-xl bg-rose-50 dark:bg-rose-900/10"><strong>Connection Error:</strong> {error}</div>;
  if (!event) return <div className="text-center p-8 text-slate-400 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-xl">Event not found. Please select an active event in the widget manager.</div>;

  const imageUrl = event.imageUrl || event.logoUrl || event.headerImage || null;
  const cleanDescription = event.description?.replace(/<[^>]+>/g, '').replace(/&amp;nbsp;|&nbsp;/g, ' ').trim() || '';
  const eventDateStr = event.startsAt ? format(new Date(event.startsAt), 'EEEE, MMMM d, yyyy') : '';
  const eventTimeStr = event.startsAt ? format(new Date(event.startsAt), 'h:mm a') : '';
  
  const rawPublicUrl = event.publicUrl || event.churchCenterUrl || '';
  const hasPublicUrl = Boolean(rawPublicUrl && rawPublicUrl !== '#' && rawPublicUrl !== 'null');
  const publicUrl = hasPublicUrl ? rawPublicUrl : '#';

  // Smart button label default: if ctaText is empty or generic Register Now for calendar event, use Learn More
  const defaultLabel = eventSource === 'calendar' ? 'Learn More' : 'Register Now';
  const buttonLabel = (ctaText && ctaText !== 'Register Now') ? ctaText : (eventSource === 'calendar' ? 'Learn More' : (ctaText || 'Register Now'));

  // 1. HERO STYLE
  if (eventStyle === 'hero') {
    return (
      <div className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow-xl bg-slate-900 text-white min-h-[360px] flex flex-col justify-end group">
        {imageUrl ? (
          <div className="absolute inset-0">
            <img src={imageUrl} alt={event.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700 opacity-60" />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/70 to-slate-950/30" />
          </div>
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-950 opacity-95" />
        )}

        <div className="relative z-10 p-6 md:p-8 flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider bg-white/10 backdrop-blur-md border border-white/20 text-white shadow-sm">
              <Sparkles size={13} className="text-amber-400" /> Featured Event
            </span>
            {eventDateStr && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-black/40 backdrop-blur-md border border-white/10 text-slate-200">
                <Calendar size={13} className="text-indigo-400" /> {eventDateStr} {eventTimeStr ? `• ${eventTimeStr}` : ''}
              </span>
            )}
          </div>

          <h1 className="text-2xl sm:text-3xl md:text-4xl font-black text-white leading-tight tracking-tight drop-shadow-md">
            {event.name}
          </h1>

          {showLocation && event.location && (
            <div className="flex items-center gap-2 text-sm text-slate-300 font-medium">
              <MapPin size={16} className="text-rose-400 shrink-0" />
              <span className="truncate">{event.location}</span>
            </div>
          )}

          {cleanDescription && (
            <p className="text-sm sm:text-base text-slate-300/90 line-clamp-2 max-w-2xl font-normal leading-relaxed">
              {cleanDescription}
            </p>
          )}

          {/* Countdown Ticker */}
          {showCountdown && timeLeft && (
            <div className="grid grid-cols-4 gap-2 sm:gap-3 max-w-xs pt-1">
              {[
                { label: 'Days', val: timeLeft.days },
                { label: 'Hours', val: timeLeft.hours },
                { label: 'Mins', val: timeLeft.minutes },
                { label: 'Secs', val: timeLeft.seconds },
              ].map((t, idx) => (
                <div key={idx} className="flex flex-col items-center justify-center p-2 rounded-xl bg-white/10 backdrop-blur-md border border-white/15">
                  <span className="text-lg sm:text-xl font-black text-white tracking-tight">{String(t.val).padStart(2, '0')}</span>
                  <span className="text-[9px] uppercase font-bold tracking-wider text-slate-300">{t.label}</span>
                </div>
              ))}
            </div>
          )}

          <div className="pt-2">
            {hasPublicUrl ? (
              <a
                href={publicUrl}
                target="_blank"
                rel="noreferrer"
                className={`inline-flex items-center gap-2.5 px-6 py-3.5 rounded-xl font-extrabold text-white text-base shadow-lg hover:shadow-2xl transition transform hover:-translate-y-0.5 ${activeTheme.bg} ${activeTheme.hoverBg}`}
              >
                {buttonLabel} <ArrowRight size={18} />
              </a>
            ) : eventSource === 'registrations' ? (
               <span className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-extrabold bg-white/10 backdrop-blur-md border border-white/20 text-slate-200">
                Registration Link Unavailable
              </span>
            ) : (
              <span className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-extrabold bg-white/10 backdrop-blur-md border border-white/20 text-slate-200">
                No Registration Required
              </span>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 2. COMPACT STYLE
  if (eventStyle === 'compact') {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-sm hover:shadow-md transition flex flex-col sm:flex-row sm:items-center justify-between gap-4 group">
        <div className="flex items-center gap-4 min-w-0">
          {imageUrl ? (
            <img src={imageUrl} alt={event.name} className="w-14 h-14 rounded-lg object-cover shrink-0 border border-slate-100 dark:border-slate-800" />
          ) : (
            <div className={`w-14 h-14 rounded-lg flex items-center justify-center shrink-0 border ${activeTheme.badge}`}>
              <Calendar size={24} className={activeTheme.text} />
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">Event</span>
              {event.startsAt && <span className="text-xs text-slate-500 font-bold">{format(new Date(event.startsAt), 'MMM d, h:mm a')}</span>}
            </div>
            <h3 className="font-bold text-base sm:text-lg text-slate-900 dark:text-white truncate group-hover:text-indigo-600 transition mt-0.5">{event.name}</h3>
            {showLocation && event.location && (
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate flex items-center gap-1 mt-0.5">
                <MapPin size={12} className="shrink-0 text-slate-400" /> {event.location}
              </p>
            )}
          </div>
        </div>

        <div className="shrink-0 flex items-center gap-3">
          {showCountdown && timeLeft && (
            <div className="hidden md:flex items-center gap-2 text-xs font-mono font-bold text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
              <span>{timeLeft.days}d</span>:<span>{String(timeLeft.hours).padStart(2, '0')}h</span>:<span>{String(timeLeft.minutes).padStart(2, '0')}m</span>
            </div>
          )}
          {hasPublicUrl ? (
            <a
              href={publicUrl}
              target="_blank"
              rel="noreferrer"
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-sm font-bold text-white transition ${activeTheme.bg} ${activeTheme.hoverBg} shadow-sm whitespace-nowrap`}
            >
              {buttonLabel} <ArrowRight size={14} />
            </a>
          ) : eventSource === 'registrations' ? (
             <span className="inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Link Unavailable
            </span>
          ) : (
            <span className="inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 whitespace-nowrap">
              No Signup Needed
            </span>
          )}
        </div>
      </div>
    );
  }

  // 3. CARD STYLE (Default)
  return (
    <div className="max-w-xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-md hover:shadow-xl transition flex flex-col group">
      {imageUrl && (
        <div className={`w-full ${imageRatio === '1:1' ? 'aspect-square' : 'aspect-video'} bg-slate-100 dark:bg-slate-950 relative overflow-hidden border-b border-slate-100 dark:border-slate-800`}>
          <img src={imageUrl} alt={event.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
          <div className="absolute top-3 right-3">
            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider bg-black/60 backdrop-blur-md text-white border border-white/20 shadow">
              <Sparkles size={12} className="text-amber-400" /> Featured
            </span>
          </div>
        </div>
      )}

      <div className="p-6 flex-1 flex flex-col gap-4">
        <div>
          {eventDateStr && (
            <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 mb-1.5">
              <Calendar size={14} /> {eventDateStr} {eventTimeStr ? `at ${eventTimeStr}` : ''}
            </div>
          )}
          <h2 className="text-2xl font-black text-slate-900 dark:text-white leading-snug group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition">
            {event.name}
          </h2>
        </div>

        {showLocation && event.location && (
          <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400 font-medium">
            <MapPin size={15} className="text-rose-500 shrink-0" />
            <span className="truncate">{event.location}</span>
          </div>
        )}

        {cleanDescription && (
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-3">
            {cleanDescription}
          </p>
        )}

        {/* Countdown Ticker */}
        {showCountdown && timeLeft && (
          <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60 rounded-xl p-3 flex items-center justify-around text-center">
            {[
              { label: 'Days', val: timeLeft.days },
              { label: 'Hours', val: timeLeft.hours },
              { label: 'Mins', val: timeLeft.minutes },
              { label: 'Secs', val: timeLeft.seconds },
            ].map((t, idx) => (
              <div key={idx} className="flex flex-col">
                <span className="text-base font-black text-slate-900 dark:text-white">{String(t.val).padStart(2, '0')}</span>
                <span className="text-[9px] uppercase font-bold text-slate-400 tracking-wider">{t.label}</span>
              </div>
            ))}
          </div>
        )}

        <div className="mt-auto pt-2 space-y-2">
          {event.registrationUrl && publicUrl && event.registrationUrl !== publicUrl ? (
            <div className="flex flex-col sm:flex-row gap-2">
              <a
                href={event.registrationUrl}
                target="_blank"
                rel="noreferrer"
                className={`flex-1 inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl font-bold text-white text-sm shadow-md hover:shadow-lg transition ${activeTheme.bg} ${activeTheme.hoverBg}`}
              >
                {buttonLabel} <ArrowRight size={16} />
              </a>
              <a
                href={publicUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl font-bold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-sm transition"
              >
                Details <ExternalLink size={14} />
              </a>
            </div>
          ) : hasPublicUrl ? (
            <a
              href={publicUrl}
              target="_blank"
              rel="noreferrer"
              className={`w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl font-bold text-white text-sm shadow-md hover:shadow-lg transition ${activeTheme.bg} ${activeTheme.hoverBg}`}
            >
              {buttonLabel} <ArrowRight size={16} />
            </a>
          ) : eventSource === 'registrations' ? (
             <div className="w-full text-center px-4 py-3 rounded-xl font-bold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/80 text-sm">
              Registration Link Unavailable
            </div>
          ) : (
            <div className="w-full text-center px-4 py-3 rounded-xl font-bold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/80 text-sm">
              No Registration Required
            </div>
          )}
          <AddToCalendarButtons event={event} />
        </div>
      </div>
    </div>
  );
}
