// src/components/shared/FlowCalendarPicker.jsx
// Safe, accessible date-range picker (fixes Invalid Interval crash, UTC shift, keyboard & mobile overflow).
import { useState, useRef, useEffect } from "react";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, X } from "lucide-react";
import {
  addDays,
  addMonths,
  differenceInCalendarDays,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  startOfDay,
  startOfMonth,
  startOfWeek,
  subMonths,
} from "date-fns";
import { parseDateLocal } from "@/lib/domain/dates";
import { cn } from "@/lib/utils";

export function FlowCalendarPicker({
  startDate,
  endDate,
  onChange,
  onClear,
  placeholder = "Select dates",
  maxDays = null,
  align = "left",
  className = "",
}) {
  const [open, setOpen] = useState(false);
  const initialStart = parseDateLocal(startDate);
  const [viewMonth, setViewMonth] = useState(() => initialStart || new Date());
  const containerRef = useRef(null);

  useEffect(() => {
    if (open) {
      const s = parseDateLocal(startDate);
      if (s) setViewMonth(s);
    }
  }, [open, startDate]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        // Complete single-day range cleanly if user closes mid-selection
        if (startDate && !endDate) onChange?.(startDate, startDate);
        setOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === "Escape") {
        if (startDate && !endDate) onChange?.(startDate, startDate);
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside, { passive: true });
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open, startDate, endDate, onChange]);

  const parsedStart = parseDateLocal(startDate);
  const parsedEnd = parseDateLocal(endDate);
  const safeStart = parsedStart ? startOfDay(parsedStart) : null;
  const safeEnd = parsedEnd ? startOfDay(parsedEnd) : null;
  const hasValidInterval = Boolean(safeStart && safeEnd && safeStart.getTime() <= safeEnd.getTime());

  const monthStart = startOfMonth(viewMonth);
  const monthEnd = endOfMonth(monthStart);
  const gridStart = startOfWeek(monthStart);
  const gridEnd = endOfWeek(monthEnd);
  const days = eachDayOfInterval({ start: gridStart, end: gridEnd });

  const handleDayClick = (day) => {
    const picked = startOfDay(day);
    const iso = format(picked, "yyyy-MM-dd");

    if (!safeStart || (safeStart && safeEnd)) {
      onChange?.(iso, "");
      return;
    }

    let rangeStart = safeStart;
    let rangeEnd = picked;
    if (rangeEnd.getTime() < rangeStart.getTime()) {
      [rangeStart, rangeEnd] = [rangeEnd, rangeStart];
    }

    if (maxDays && differenceInCalendarDays(rangeEnd, rangeStart) > maxDays) {
      rangeEnd = addDays(rangeStart, maxDays);
    }

    onChange?.(format(rangeStart, "yyyy-MM-dd"), format(rangeEnd, "yyyy-MM-dd"));
    setOpen(false);
  };

  const handleDone = () => {
    if (safeStart && !safeEnd) {
      const iso = format(safeStart, "yyyy-MM-dd");
      onChange?.(iso, iso);
    }
    setOpen(false);
  };

  const displayLabel = () => {
    if (safeStart && safeEnd) {
      if (isSameDay(safeStart, safeEnd)) return format(safeStart, "dd MMM yyyy");
      return `${format(safeStart, "dd MMM")} – ${format(safeEnd, "dd MMM yyyy")}`;
    }
    if (safeStart) return `${format(safeStart, "dd MMM")} – …`;
    return placeholder;
  };

  return (
    <div ref={containerRef} className={cn("relative inline-block w-full sm:w-auto", className)}>
      <div className="flex items-center w-full">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-haspopup="dialog"
          className={cn(
            "flex h-8 w-full items-center gap-1.5 rounded-lg border border-input/90 bg-card/85 px-2.5 text-left text-[11px] font-medium shadow-soft transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
            safeStart ? "text-foreground" : "text-muted-foreground",
            (safeStart || safeEnd) && onClear ? "pr-7" : ""
          )}
        >
          <CalendarIcon className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
          <span className="truncate">{displayLabel()}</span>
        </button>

        {(safeStart || safeEnd) && onClear && (
          <button
            type="button"
            aria-label="Clear date range"
            onClick={(e) => {
              e.stopPropagation();
              onClear();
              setOpen(false);
            }}
            className="absolute right-2 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div
          role="dialog"
          aria-label="Choose date range"
          className={cn(
            "absolute z-50 mt-2 w-[290px] max-w-[calc(100vw-2rem)] rounded-2xl border border-border bg-popover p-3.5 text-popover-foreground shadow-xl",
            align === "right" ? "right-0" : "left-0"
          )}
        >
          <div className="flex items-center justify-between mb-3">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => setViewMonth((m) => subMonths(m, 1))}
              className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-sm font-bold text-foreground">
              {format(viewMonth, "MMMM yyyy")}
            </span>
            <button
              type="button"
              aria-label="Next month"
              onClick={() => setViewMonth((m) => addMonths(m, 1))}
              className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-0.5 mb-1 text-center text-[11px] font-semibold text-muted-foreground">
            {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
              <div key={d} className="py-1">{d}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-0.5">
            {days.map((day) => {
              const inMonth = isSameMonth(day, monthStart);
              const isStart = safeStart ? isSameDay(day, safeStart) : false;
              const isEnd = safeEnd ? isSameDay(day, safeEnd) : false;
              const inRange =
                hasValidInterval &&
                day.getTime() > safeStart.getTime() &&
                day.getTime() < safeEnd.getTime();
              const isToday = isSameDay(day, startOfDay(new Date()));

              return (
                <button
                  key={format(day, "yyyy-MM-dd")}
                  type="button"
                  onClick={() => handleDayClick(day)}
                  className={cn(
                    "h-8 w-full rounded-lg text-xs font-medium transition-colors num",
                    !inMonth && "text-muted-foreground/40",
                    inMonth && !isStart && !isEnd && !inRange && "text-foreground hover:bg-muted",
                    inRange && "bg-primary/15 text-primary rounded-none",
                    (isStart || isEnd) && "bg-primary text-primary-foreground font-bold shadow-sm",
                    isToday && !isStart && !isEnd && "ring-1 ring-primary/50"
                  )}
                >
                  {format(day, "d")}
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-2.5">
            <span className="text-[11px] text-muted-foreground">
              {maxDays ? `Max ${Math.round(maxDays / 30)} mo range` : "Pick start & end"}
            </span>
            <div className="flex items-center gap-1.5">
              {onClear && (safeStart || safeEnd) && (
                <button
                  type="button"
                  onClick={() => {
                    onClear();
                    setOpen(false);
                  }}
                  className="rounded-md px-2.5 py-1 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={handleDone}
                className="rounded-md bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground hover:opacity-95"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default FlowCalendarPicker;
