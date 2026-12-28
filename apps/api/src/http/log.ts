/**
 * Structured logs. Callers pass named fields, never request bodies, addresses,
 * coordinates, labels, cookies or full URLs.
 */
export type Log = (event: string, fields: Record<string, string | number | null>) => void;

export const consoleLog: Log = (event, fields) => {
  console.log(JSON.stringify({ time: new Date().toISOString(), event, ...fields }));
};
