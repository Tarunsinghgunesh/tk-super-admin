const IST_TZ = "Asia/Kolkata";

export function formatIstFullClock(date: Date): string {
  const weekday = new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TZ,
    weekday: "short",
  }).format(date);
  const dayMonth = new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TZ,
    day: "2-digit",
    month: "short",
  }).format(date);
  const time = new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TZ,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  })
    .format(date)
    .toUpperCase();

  return `${weekday}, ${dayMonth} • ${time} IST`;
}

export function formatIstCompactClock(date: Date): string {
  return (
    new Intl.DateTimeFormat("en-IN", {
      timeZone: IST_TZ,
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    })
      .format(date)
      .toUpperCase()
  );
}

export function formatIstSyncTime(date: Date): string {
  const time = new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TZ,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  })
    .format(date)
    .toUpperCase();
  return `${time} IST`;
}

export function formatIstRelativeAndExact(
  isoOrDate: string | Date,
  nowMs: number = Date.now()
): string {
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return String(isoOrDate);

  const diffSec = Math.max(0, Math.floor((nowMs - d.getTime()) / 1000));
  let relative: string;
  if (diffSec < 60) {
    relative = "Just now";
  } else if (diffSec < 3600) {
    relative = `${Math.floor(diffSec / 60)} min ago`;
  } else if (diffSec < 86400) {
    const hrs = Math.floor(diffSec / 3600);
    relative = `${hrs} hr${hrs > 1 ? "s" : ""} ago`;
  } else {
    const days = Math.floor(diffSec / 86400);
    if (days <= 7) {
      relative = `${days}d ago`;
    } else {
      relative = new Intl.DateTimeFormat("en-IN", {
        timeZone: IST_TZ,
        day: "2-digit",
        month: "short",
      }).format(d);
    }
  }

  const clock = new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  })
    .format(d)
    .toUpperCase();

  return `${relative} • ${clock} IST`;
}
