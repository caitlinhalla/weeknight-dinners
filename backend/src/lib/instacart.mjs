// Instacart Developer Platform: turn a to-buy list into a shoppable Instacart page.

const UNITS = new Set(["each", "lb", "oz", "g", "kg", "cup", "tbsp", "tsp", "ml", "l", "can", "package", "bunch", "head", "clove"]);
const s = (v, n) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);

/** Build the request body from the page's items: [{name, display, quantity, unit}]. */
export function shoppingListBody(items, { title = "This week's dinners", linkback } = {}) {
  const seen = new Set();
  const line_items = (Array.isArray(items) ? items : [])
    .map((i) => ({ name: s(i?.name || i?.display, 80), display: s(i?.display || i?.name, 120), q: Number(i?.quantity), u: s(i?.unit, 20).toLowerCase() }))
    .filter((i) => i.name && !seen.has(i.name.toLowerCase()) && seen.add(i.name.toLowerCase()))
    .slice(0, 100)
    .map((i) => ({
      name: i.name,
      display_text: i.display,
      ...(i.q > 0 && UNITS.has(i.u) ? { line_item_measurements: [{ quantity: i.q, unit: i.u }] } : {}),
    }));
  return {
    title: s(title, 80),
    link_type: "shopping_list",
    expires_in: 30,
    line_items,
    ...(linkback ? { landing_page_configuration: { partner_linkback_url: linkback } } : {}),
  };
}

export async function createShoppingList(apiKey, baseUrl, body) {
  const res = await fetch(baseUrl.replace(/\/$/, "") + "/idp/v1/products/products_link", {
    method: "POST",
    headers: { authorization: "Bearer " + apiKey, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.products_link_url) throw new Error(`Instacart ${res.status}`);
  return json.products_link_url;
}
