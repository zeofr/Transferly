const dateTime = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});

// Fixed time zone: Vercel renders in UTC otherwise.
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));
