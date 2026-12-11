// "Show me these transactions" links from the Dashboard to the Transactions tab.
// A drill is { label, start?, end?, accounts?, show, categories?, merchant? } where
// show is one of: income | spending | saving | flow (everything but transfers) | all.
// The rules match how the Dashboard adds things up, so the totals agree.
import { categoryKind, merchantKey } from "./categorize.js";

export function matchDrill(t, d) {
  if (!d) return true;
  if (d.start && t.date < d.start) return false;
  if (d.end && t.date > d.end) return false;
  if (d.accounts?.length && !d.accounts.includes(t.account)) return false;
  if (d.categories?.length && !d.categories.includes(t.category)) return false;
  const kind = categoryKind(t.category);
  if (d.show === "income" && !(t.amount > 0 && kind === "income")) return false;
  if (d.show === "spending" && kind !== "spending") return false; // refunds included: they lower spending
  if (d.show === "saving" && kind !== "saving") return false;
  if (d.show === "flow" && kind === "transfer") return false;
  if (d.merchant && !(t.amount < 0 && kind === "spending" && (merchantKey(t.description) || t.description) === d.merchant)) return false;
  return true;
}
