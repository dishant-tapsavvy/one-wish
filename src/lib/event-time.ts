export function getLocalNewYear2027Timestamp(): number {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  return getNewYear2027TimestampForTimeZone(timeZone);
}

export function getNewYear2027TimestampForTimeZone(timeZone: string): number {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const targetWallTime = Date.UTC(2027, 0, 1, 0, 0, 0);
  let timestamp = targetWallTime;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const values = Object.fromEntries(
      formatter.formatToParts(new Date(timestamp)).map((part) => [part.type, part.value]),
    );
    const observedWallTime = Date.UTC(
      Number(values.year),
      Number(values.month) - 1,
      Number(values.day),
      Number(values.hour),
      Number(values.minute),
      Number(values.second),
    );
    const adjustment = observedWallTime - targetWallTime;
    if (adjustment === 0) break;
    timestamp -= adjustment;
  }

  return timestamp;
}
