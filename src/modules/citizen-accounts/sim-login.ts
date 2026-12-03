/** Predictable citizen login for a simulation sleutelhanger. */

export function sleutelhangerId(passCode: string): string {
  const trimmed = passCode.trim();
  if (!/^\d+$/.test(trimmed) || trimmed.length > 12) {
    throw new Error("De barcode van een sleutelhanger moet uit 12 cijfers bestaan");
  }
  const bare = String(Number(trimmed));
  if (bare.length > 12) {
    throw new Error("De barcode van een sleutelhanger moet uit 12 cijfers bestaan");
  }
  return bare.padStart(12, "0");
}

export function simulationPassEmail(passCode: string): string {
  return `pas${sleutelhangerId(passCode)}@example.test`;
}
