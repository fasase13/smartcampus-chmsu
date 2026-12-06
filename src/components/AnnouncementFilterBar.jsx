"use client";

import { Search, X } from "lucide-react";
import { ANNOUNCEMENT_CATEGORIES } from "@/lib/constants";

const FILTER_OPTIONS = [
  { value: "all", label: "All" },
  ...ANNOUNCEMENT_CATEGORIES,
];

/**
 * Shared announcement search input + crisp rectangular category filter buttons
 * (`All`, `General`, `Academic`, `Emergency`, `Event`, `Advisory`).
 */
export default function AnnouncementFilterBar({
  searchQuery,
  onSearchChange,
  category,
  onCategoryChange,
}) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-chmsu-border bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="relative min-w-[220px] flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search announcements..."
          className="w-full rounded-lg border border-chmsu-border bg-chmsu-canvas py-2 pl-9 pr-8 text-sm text-slate-900 outline-none focus:border-chmsu-green focus:bg-white"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => onSearchChange("")}
            aria-label="Clear announcement search"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-md p-1 text-slate-400 hover:text-slate-600"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {FILTER_OPTIONS.map((cat) => {
          const active = category === cat.value;
          return (
            <button
              key={cat.value}
              type="button"
              onClick={() => onCategoryChange(cat.value)}
              className={`min-h-9 cursor-pointer rounded-lg px-3 text-xs font-semibold transition ${
                active
                  ? "bg-[#143D29] text-white"
                  : "border border-chmsu-border bg-white text-slate-700 hover:border-chmsu-green"
              }`}
            >
              {cat.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
