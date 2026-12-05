"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import {
  AlertTriangle,
  Building2,
  Calendar,
  Clock,
  Globe,
  MapPin,
  Maximize2,
  Megaphone,
  Minimize2,
  Pin,
  Radio,
  Search,
  Users,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useSupabaseRealtime } from "@/hooks/useSupabaseRealtime";
import {
  ANNOUNCEMENT_CATEGORIES,
  ANNOUNCEMENT_PRIORITIES,
  getAvailabilityMeta,
  normalizeAnnouncementCategory,
} from "@/lib/constants";
import AnnouncementAttachment from "@/components/AnnouncementAttachment";

const KIOSK_CATEGORIES = [
  { value: "all", label: "All" },
  ...ANNOUNCEMENT_CATEGORIES,
];

const KIOSK_AVAILABILITY_FILTERS = [
  { value: "all", label: "All" },
  { value: "available", label: "Available" },
  { value: "in_class", label: "In Class" },
  { value: "in_meeting", label: "In Meeting" },
  { value: "on_leave", label: "On Leave" },
];

function formatDateTime(isoString) {
  if (!isoString) return "";
  return new Intl.DateTimeFormat("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(isoString));
}

function formatDateShort(isoString) {
  if (!isoString) return "";
  return new Intl.DateTimeFormat("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(isoString));
}

export default function KioskDisplay({
  campus,
  initialAnnouncements = [],
  initialFaculty = [],
}) {
  const [activeTab, setActiveTab] = useState("announcements");
  const [announcements, setAnnouncements] = useState(initialAnnouncements);
  const [faculty, setFaculty] = useState(initialFaculty);
  const [activeCategory, setActiveCategory] = useState("all");
  const [announcementQuery, setAnnouncementQuery] = useState("");
  const [facultyQuery, setFacultyQuery] = useState("");
  const [availabilityFilter, setAvailabilityFilter] = useState("all");
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [now, setNow] = useState(null);

  // Live clock
  useEffect(() => {
    const tick = () => setNow(new Date());
    const initTimer = setTimeout(tick, 0);
    const interval = setInterval(tick, 1000);
    return () => {
      clearTimeout(initTimer);
      clearInterval(interval);
    };
  }, []);

  // Fullscreen listener
  useEffect(() => {
    function handleFsChange() {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
    document.addEventListener("fullscreenchange", handleFsChange);
    return () =>
      document.removeEventListener("fullscreenchange", handleFsChange);
  }, []);

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Browser may restrict fullscreen API
    }
  }

  const refreshAnnouncements = useCallback(async () => {
    const supabase = createClient();
    const nowIso = new Date().toISOString();
    const { data } = await supabase
      .from("announcements")
      .select(
        "id, campus_id, title, body, category, priority, is_pinned, event_start_at, event_end_at, published_at, expires_at, attachment_url, attachment_path, attachment_name, attachment_type, attachment_size"
      )
      .eq("is_active", true)
      .eq("is_public", true)
      .lte("published_at", nowIso)
      .or(`campus_id.eq.${campus.id},campus_id.is.null`)
      .order("is_pinned", { ascending: false })
      .order("published_at", { ascending: false })
      .limit(80);

    if (data) {
      setAnnouncements(
        data.filter(
          (item) => !item.expires_at || new Date(item.expires_at) > new Date()
        )
      );
    }
  }, [campus.id]);

  const refreshFaculty = useCallback(async () => {
    const supabase = createClient();
    const { data } = await supabase
      .from("public_faculty_availability")
      .select(
        "id, campus_id, full_name, department, job_title, office_location, availability_status, availability_note, availability_updated_at"
      )
      .eq("campus_id", campus.id)
      .order("full_name", { ascending: true });

    if (data) setFaculty(data);
  }, [campus.id]);

  useSupabaseRealtime({
    channelName: `kiosk-${campus.slug}`,
    tables: [
      { table: "announcements", event: "*" },
      { table: "profiles", event: "*", filter: `campus_id=eq.${campus.id}` },
    ],
    onStatusChange: (status) => {
      setRealtimeConnected(status === "SUBSCRIBED");
    },
    onEvent: (payload) => {
      if (!payload || payload.eventType === "FOCUS_SYNC") {
        refreshAnnouncements();
        refreshFaculty();
        return;
      }
      if (payload.table === "profiles") {
        refreshFaculty();
      } else {
        refreshAnnouncements();
      }
    },
  });

  const featuredNotice = useMemo(
    () =>
      announcements.find(
        (a) => a.priority === "urgent" || a.category === "emergency"
      ) ??
      announcements.find((a) => a.is_pinned) ??
      null,
    [announcements]
  );

  const filteredAnnouncements = useMemo(() => {
    const q = announcementQuery.trim().toLowerCase();
    return announcements.filter((a) => {
      if (
        activeCategory !== "all" &&
        normalizeAnnouncementCategory(a.category) !== activeCategory
      ) {
        return false;
      }
      if (!q) return true;
      return (
        a.title?.toLowerCase().includes(q) || a.body?.toLowerCase().includes(q)
      );
    });
  }, [activeCategory, announcementQuery, announcements]);

  const calendarEvents = useMemo(
    () =>
      announcements
        .filter(
          (a) =>
            normalizeAnnouncementCategory(a.category) === "event" ||
            Boolean(a.event_start_at)
        )
        .sort((a, b) => {
          const aTime = new Date(
            a.event_start_at || a.published_at || 0
          ).getTime();
          const bTime = new Date(
            b.event_start_at || b.published_at || 0
          ).getTime();
          return aTime - bTime;
        }),
    [announcements]
  );

  const filteredFaculty = useMemo(() => {
    const q = facultyQuery.trim().toLowerCase();
    return faculty.filter((f) => {
      if (
        availabilityFilter !== "all" &&
        f.availability_status !== availabilityFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        f.full_name?.toLowerCase().includes(q) ||
        f.department?.toLowerCase().includes(q) ||
        f.office_location?.toLowerCase().includes(q) ||
        f.job_title?.toLowerCase().includes(q)
      );
    });
  }, [availabilityFilter, faculty, facultyQuery]);

  const availableCount = useMemo(
    () => faculty.filter((f) => f.availability_status === "available").length,
    [faculty]
  );

  return (
    <div className="flex min-h-dvh w-full flex-col bg-chmsu-canvas text-slate-900">
      {/* Kiosk Top Header */}
      <header className="shrink-0 border-b-4 border-chmsu-gold bg-chmsu-forest px-5 py-3.5 text-white">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white p-1 shadow-sm">
              <Image
                src="/images/chmsu-logo.jpg"
                alt="Carlos Hilado Memorial State University Seal"
                width={52}
                height={52}
                priority
                className="h-full w-full rounded-full object-contain"
              />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-chmsu-gold">
                Carlos Hilado Memorial State University &bull; Public Information
                Kiosk
              </p>
              <div className="mt-0.5 flex items-center gap-2.5">
                <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                  CHMSU {campus.name}
                </h1>
                <span className="inline-flex items-center gap-1.5 rounded-md bg-white/15 px-2.5 py-0.5 text-xs font-medium text-white">
                  <Radio
                    className={`h-3.5 w-3.5 ${
                      realtimeConnected
                        ? "animate-pulse text-emerald-300"
                        : "text-slate-300"
                    }`}
                  />
                  {realtimeConnected ? "Live Sync" : "Connecting..."}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-right tabular-nums">
              <p className="text-2xl font-bold leading-none text-chmsu-gold sm:text-3xl">
                {now
                  ? new Intl.DateTimeFormat("en-PH", {
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    }).format(now)
                  : "--:--:--"}
              </p>
              <p className="mt-1 text-xs font-medium text-white/85 sm:text-sm">
                {now
                  ? new Intl.DateTimeFormat("en-PH", {
                      weekday: "long",
                      month: "long",
                      day: "numeric",
                      year: "numeric",
                    }).format(now)
                  : ""}
              </p>
            </div>

            <button
              type="button"
              onClick={toggleFullscreen}
              title={isFullscreen ? "Exit Fullscreen" : "Enter Fullscreen (F11)"}
              className="inline-flex min-h-12 min-w-12 cursor-pointer items-center justify-center rounded-lg border border-white/25 bg-white/10 px-3 text-white transition hover:bg-white/20"
            >
              {isFullscreen ? (
                <Minimize2 className="h-5 w-5" />
              ) : (
                <Maximize2 className="h-5 w-5" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Touch-Friendly 3-Item Kiosk Navigation Bar */}
      <nav
        aria-label="Kiosk Navigation"
        className="shrink-0 border-b border-chmsu-border bg-white px-5 py-3 shadow-2xs"
      >
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-2.5 sm:grid-cols-3">
          {[
            {
              id: "announcements",
              label: "Announcements",
              icon: Megaphone,
              count: announcements.length,
            },
            {
              id: "calendar",
              label: "University Calendar & Events",
              icon: Calendar,
              count: calendarEvents.length,
            },
            {
              id: "instructors",
              label: "Instructor Availability",
              icon: Users,
              count: availableCount,
              countLabel: "Available",
            },
          ].map((tab) => {
            const active = activeTab === tab.id;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex min-h-12 cursor-pointer items-center justify-center gap-2.5 rounded-lg border px-4 py-2.5 text-sm font-bold transition ${
                  active
                    ? "border-[#143D29] bg-[#143D29] text-white shadow-xs"
                    : "border-chmsu-border bg-chmsu-canvas text-chmsu-forest hover:border-chmsu-green hover:bg-white"
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span>{tab.label}</span>
                <span
                  className={`rounded-md px-2 py-0.5 text-xs font-bold tabular-nums ${
                    active
                      ? "bg-white/20 text-white"
                      : "bg-slate-200/80 text-slate-700"
                  }`}
                >
                  {tab.count}
                  {tab.countLabel ? ` ${tab.countLabel}` : ""}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Main Content Area */}
      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-5 p-5">
        {/* TAB 1: ANNOUNCEMENTS */}
        {activeTab === "announcements" && (
          <>
            {featuredNotice && (
              <div
                className={`rounded-xl border px-5 py-3.5 ${
                  featuredNotice.priority === "urgent" ||
                  featuredNotice.category === "emergency"
                    ? "border-chmsu-flame/40 bg-chmsu-flame text-white"
                    : "border-chmsu-gold/60 bg-chmsu-gold/20 text-chmsu-forest"
                }`}
              >
                <div className="flex items-start gap-3">
                  {featuredNotice.priority === "urgent" ||
                  featuredNotice.category === "emergency" ? (
                    <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0" />
                  ) : (
                    <Pin className="mt-0.5 h-5 w-5 shrink-0 text-chmsu-forest" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-black/15 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider">
                        Featured Notice
                      </span>
                      <span className="text-sm font-extrabold">
                        {featuredNotice.title}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs opacity-95 sm:text-sm">
                      {featuredNotice.body}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Category Filters + Search */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-chmsu-border bg-white p-4">
              <div className="flex flex-wrap gap-2">
                {KIOSK_CATEGORIES.map((cat) => {
                  const active = activeCategory === cat.value;
                  return (
                    <button
                      key={cat.value}
                      type="button"
                      onClick={() => setActiveCategory(cat.value)}
                      className={`min-h-10 cursor-pointer rounded-lg px-4 py-2 text-xs font-bold transition ${
                        active
                          ? "bg-[#143D29] text-white"
                          : "border border-chmsu-border bg-chmsu-canvas text-slate-700 hover:border-chmsu-green"
                      }`}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>

              <div className="relative min-w-[240px] flex-1 sm:max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={announcementQuery}
                  onChange={(e) => setAnnouncementQuery(e.target.value)}
                  placeholder="Search announcements..."
                  className="w-full rounded-lg border border-chmsu-border bg-chmsu-canvas py-2 pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-chmsu-green focus:bg-white"
                />
              </div>
            </div>

            {/* Announcements Grid */}
            {filteredAnnouncements.length === 0 ? (
              <div className="rounded-2xl border border-chmsu-border bg-white p-12 text-center text-base text-slate-500">
                No public announcements available for this category right now.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {filteredAnnouncements.map((item) => {
                  const priorityMeta =
                    ANNOUNCEMENT_PRIORITIES.find(
                      (p) => p.value === item.priority
                    ) ?? ANNOUNCEMENT_PRIORITIES[0];

                  return (
                    <article
                      key={item.id}
                      className="flex flex-col justify-between rounded-2xl border border-chmsu-border bg-white p-5 shadow-2xs"
                    >
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                                item.campus_id
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                  : "border-indigo-200 bg-indigo-50 text-indigo-800"
                              }`}
                            >
                              {item.campus_id ? (
                                <Building2 className="h-3 w-3" />
                              ) : (
                                <Globe className="h-3 w-3" />
                              )}
                              {item.campus_id
                                ? `CHMSU ${campus.name}`
                                : "University-Wide"}
                            </span>
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold uppercase text-slate-700">
                              {normalizeAnnouncementCategory(item.category)}
                            </span>
                            {item.priority !== "normal" && (
                              <span
                                className={`rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase ${priorityMeta.badgeClass}`}
                              >
                                {priorityMeta.label}
                              </span>
                            )}
                          </div>
                          <span className="text-xs font-medium text-slate-500 tabular-nums">
                            {formatDateShort(item.published_at)}
                          </span>
                        </div>

                        <h2 className="mt-3 text-lg font-bold text-chmsu-forest">
                          {item.title}
                        </h2>
                        <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-slate-700">
                          {item.body}
                        </p>
                      </div>

                      {(item.attachment_url || item.attachment_path) && (
                        <AnnouncementAttachment
                          announcement={item}
                          url={item.attachment_url}
                          name={item.attachment_name}
                          type={item.attachment_type}
                          size={item.attachment_size}
                        />
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* TAB 2: UNIVERSITY CALENDAR & EVENTS */}
        {activeTab === "calendar" && (
          <section className="space-y-4">
            <div className="rounded-2xl border border-chmsu-border bg-white p-5">
              <h2 className="flex items-center gap-2 text-xl font-bold text-chmsu-forest">
                <Calendar className="h-5 w-5 text-chmsu-green" />
                University Calendar &amp; Events
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Scheduled campus and university-wide events for CHMSU{" "}
                {campus.name}.
              </p>
            </div>

            {calendarEvents.length === 0 ? (
              <div className="rounded-2xl border border-chmsu-border bg-white p-12 text-center text-base text-slate-500">
                No scheduled events are currently posted.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {calendarEvents.map((ev) => (
                  <article
                    key={ev.id}
                    className="rounded-2xl border border-chmsu-border bg-white p-5 shadow-2xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-0.5 text-xs font-bold ${
                          ev.campus_id
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : "border-indigo-200 bg-indigo-50 text-indigo-800"
                        }`}
                      >
                        {ev.campus_id ? (
                          <Building2 className="h-3.5 w-3.5" />
                        ) : (
                          <Globe className="h-3.5 w-3.5" />
                        )}
                        {ev.campus_id
                          ? `CHMSU ${campus.name}`
                          : "University-Wide"}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-900 tabular-nums">
                        <Clock className="h-3.5 w-3.5" />
                        {ev.event_start_at
                          ? formatDateTime(ev.event_start_at)
                          : formatDateShort(ev.published_at)}
                      </span>
                    </div>

                    <h3 className="mt-3 text-lg font-bold text-chmsu-forest">
                      {ev.title}
                    </h3>
                    <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-slate-700">
                      {ev.body}
                    </p>

                    {ev.event_end_at && (
                      <p className="mt-3 text-xs font-semibold text-slate-500 tabular-nums">
                        Ends: {formatDateTime(ev.event_end_at)}
                      </p>
                    )}

                    {(ev.attachment_url || ev.attachment_path) && (
                      <AnnouncementAttachment
                        announcement={ev}
                        url={ev.attachment_url}
                        name={ev.attachment_name}
                        type={ev.attachment_type}
                        size={ev.attachment_size}
                      />
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 3: INSTRUCTOR AVAILABILITY */}
        {activeTab === "instructors" && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-chmsu-border bg-white p-4">
              <div className="flex flex-wrap gap-2">
                {KIOSK_AVAILABILITY_FILTERS.map((st) => {
                  const active = availabilityFilter === st.value;
                  return (
                    <button
                      key={st.value}
                      type="button"
                      onClick={() => setAvailabilityFilter(st.value)}
                      className={`min-h-10 cursor-pointer rounded-lg px-4 py-2 text-xs font-bold transition ${
                        active
                          ? "bg-[#143D29] text-white"
                          : "border border-chmsu-border bg-chmsu-canvas text-slate-700 hover:border-chmsu-green"
                      }`}
                    >
                      {st.label}
                    </button>
                  );
                })}
              </div>

              <div className="relative min-w-[240px] flex-1 sm:max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={facultyQuery}
                  onChange={(e) => setFacultyQuery(e.target.value)}
                  placeholder="Search instructor name, department, or room..."
                  className="w-full rounded-lg border border-chmsu-border bg-chmsu-canvas py-2 pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-chmsu-green focus:bg-white"
                />
              </div>
            </div>

            {filteredFaculty.length === 0 ? (
              <div className="rounded-2xl border border-chmsu-border bg-white p-12 text-center text-base text-slate-500">
                No instructors match the selected status or search filter.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {filteredFaculty.map((person) => {
                  const statusMeta = getAvailabilityMeta(
                    person.availability_status
                  );
                  return (
                    <article
                      key={person.id}
                      className="rounded-2xl border border-chmsu-border bg-white p-5 shadow-2xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="truncate text-base font-bold text-slate-900">
                            {person.full_name}
                          </h3>
                          <p className="truncate text-xs font-medium text-slate-600">
                            {person.department || "CHMSU Faculty"}
                          </p>
                        </div>
                        <span
                          className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-bold ${statusMeta.badgeClass}`}
                        >
                          <span
                            className={`h-2 w-2 rounded-full ${statusMeta.dotClass}`}
                          />
                          {statusMeta.label}
                        </span>
                      </div>

                      {person.office_location && (
                        <p className="mt-3 flex items-center gap-1.5 text-sm font-medium text-chmsu-navy">
                          <MapPin className="h-4 w-4 shrink-0 text-chmsu-green" />
                          <span>{person.office_location}</span>
                        </p>
                      )}

                      {person.availability_note && (
                        <p className="mt-2 rounded-lg border border-chmsu-border bg-chmsu-canvas px-3 py-2 text-xs text-slate-700">
                          {person.availability_note}
                        </p>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
