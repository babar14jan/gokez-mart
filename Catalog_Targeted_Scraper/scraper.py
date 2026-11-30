#!/usr/bin/env python3
"""
Mac-focused targeted catalogue collector for Gokez MART.
Reads reference products and preferred brands from the Excel file.
Uses the visible source site's search endpoint when configured.
"""
import argparse, asyncio, html, json, os, re, csv, unicodedata, urllib.request
from datetime import datetime
from pathlib import Path
from urllib.parse import parse_qs, quote, urlencode, urlparse
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent
CFG = json.loads((ROOT / "config.json").read_text(encoding="utf-8"))
REF_XLSX = ROOT / "Gokez_MART_40_Grocery_Items_Reference.xlsx"
OUT = ROOT / str(CFG.get("output_dir", "Catalogue_Output"))
PRODUCTS = OUT / "Products"
OUT.mkdir(exist_ok=True)
PRODUCTS.mkdir(exist_ok=True)

SEARCH_API = str(CFG.get("search_api", "") or "")
DETAIL_URL = str(CFG.get("detail_url_template", "") or "")
DEFAULT_FILTERS = [
    "journey:standard:::store_ids:3442||3442||14121",
    "journey:quickcommerce:::store_ids:13951||13951||3160:::searchType:global",
    "journey:standard",
]

UNIT_WORDS = {"ml", "l", "litre", "liter", "g", "kg", "gm", "pcs", "pc", "pack", "packs", "piece", "pieces", "bottle", "pouch"}
SYNONYMS = {"dahi": "curd", "curd": "dahi", "suji": "rava", "rava": "suji", "poha": "chire", "chire": "poha", "jeera": "cumin", "cumin": "jeera", "chilli": "chili", "chili": "chilli", "eggs": "egg", "egg": "eggs", "chips": "chip", "chip": "chips", "water": "water", "noodles": "noodle", "noodle": "noodles", "snacks": "snack", "snack": "snacks", "cookies": "cookie", "cookie": "cookies", "biscuits": "biscuit", "biscuit": "biscuits", "drink": "beverage", "beverage": "drink"}
BAD_WORDS = ("tray", "basket", "toy", "storage", "holder", "container", "carton", "cleaning", "cleansing", "detergent", "shampoo", "sachet", "comb", "organiser", "syrup", "nozzle", "utensil", "spoon", "decorating", "palta")
BRAND_STOP = ("mother", "good", "fresh", "pure", "organic", "local", "reputable", "established")
GENERIC_BRANDS = ("reputable local brand", "established local brand", "local bengali brand", "local brand", "reputable", "established", "brand")
PROMO_PATTERNS = (
    r"\bbuy\s+now\b", r"\border\s+now\b", r"\bshop\s+now\b",
    r"\bavailable\s+only\s+on\b", r"\bdownload\s+the\s+app\b", r"\bfree\s+delivery\b",
    r"\bcashback\b", r"\boffers?\b", r"\bdiscounts?\b", r"\d+\s*%\s*off\b", r"%\s*off\b",
)
REGULATORY_WORDS = (
    "manufactur", "marketed", "imported", "packed", "fssai", "licen", "customer care",
    "address", "country of origin", "ingredient", "nutrition", "allergen", "net quantity",
    "best before", "batch", "expiry", "disclaimer", "bureau of indian standards", "grade", "standard",
)
UNAVAILABLE_VALUES = {"", "-", "--", "na", "n/a", "none", "null", "nil", "not available", "unavailable"}
UNIT_ALIASES = {
    "ml": "ml", "milliliter": "ml", "millilitre": "ml", "milliliters": "ml", "millilitres": "ml",
    "l": "l", "lt": "l", "ltr": "l", "litre": "l", "liter": "l", "litres": "l", "liters": "l",
    "g": "g", "gm": "g", "gram": "g", "grams": "g",
    "kg": "kg", "kgs": "kg", "kilogram": "kg", "kilograms": "kg",
    "pcs": "pcs", "pc": "pcs", "piece": "pcs", "pieces": "pcs", "pack": "pcs", "packs": "pcs",
}
UNIT_PATTERN = re.compile(r"(\d+(?:\.\d+)?)\s*(ml|milliliter|millilitre|l|lt|ltr|litre|liter|kg|kgs|kilogram|gm|gram|g|pcs|pc|pack|packs|piece|pieces)\b", re.I)


def ascii_text(value):
    text = unicodedata.normalize("NFKD", str(value or ""))
    return "".join(c for c in text if not unicodedata.combining(c))


def norm(value):
    return re.sub(r"[^a-z0-9]+", " ", ascii_text(value).lower()).strip()


def clean(value):
    text = re.sub(r"[^A-Za-z0-9]+", "_", ascii_text(value)).strip("_")[:80]
    return text or "product"


def split_brands(value):
    parts = re.split(r"[;/,\n]+", ascii_text(value))
    brands = []
    for part in parts:
        part = re.sub(r"\s+", " ", part).strip(" .-")
        lower = part.lower()
        if not part or len(part) > 40 or any(word in lower for word in GENERIC_BRANDS):
            continue
        if part not in brands:
            brands.append(part)
    return brands


def load_targets():
    if not REF_XLSX.exists():
        return CFG.get("targets", [])
    wb = load_workbook(REF_XLSX, data_only=True, read_only=True)
    ws = wb["40 Items"] if "40 Items" in wb.sheetnames else wb.active
    targets = []
    for row in ws.iter_rows(min_row=2, values_only=True):
        if not row or row[0] is None:
            continue
        name = ascii_text(row[1] if len(row) > 1 else "").strip()
        if not name:
            continue
        targets.append({
            "target_name": name,
            "preferred_brands": split_brands(row[2] if len(row) > 2 else ""),
            "search_query": ascii_text(row[3] if len(row) > 3 else "").strip() or name,
            "tier": str(row[4] or "").strip() if len(row) > 4 else "",
        })
    wb.close()
    return targets


def extra_targets():
    targets = []
    for item in CFG.get("extra_targets", []):
        name = ascii_text(item.get("target_name", "")).strip()
        if not name:
            continue
        targets.append({
            "target_name": name,
            "preferred_brands": [ascii_text(b).strip() for b in item.get("preferred_brands", []) if ascii_text(b).strip()],
            "search_query": ascii_text(item.get("search_query") or name).strip(),
            "tier": str(item.get("tier", "")),
            "multi": True,
            "category": str(item.get("tier", "")).lower() == "category",
        })
    return targets


def query_variants(target):
    queries = [target["search_query"]]
    seen = {norm(q) for q in queries}
    core = re.sub(r"\s+", " ", re.sub(r"[^A-Za-z0-9]+", " ", target["target_name"])).strip()
    for brand in target["preferred_brands"][:3]:
        if norm(brand) in norm(core):
            continue
        variant = f"{brand} {core}".strip()
        if norm(variant) not in seen:
            queries.append(variant)
            seen.add(norm(variant))
    return queries


def quantity_specs(target):
    text = ascii_text(target["target_name"] + " " + target["search_query"]).lower()
    specs = []
    pattern = r"(\d+(?:\.\d+)?)\s*(?:(?:-|–|to)\s*(\d+(?:\.\d+)?)\s*)?(ml|l|kg|gm|g|litre|liter)\b"
    for match in re.finditer(pattern, text):
        specs.append((float(match.group(1)), float(match.group(2) or match.group(1)), match.group(3)))
    for match in re.finditer(r"(\d+)\s*(?:pcs|pack|packs|pieces)\b", text):
        specs.append((float(match.group(1)), float(match.group(1)), "pcs"))
    return specs


def has_term(title, term):
    return re.search(r"(?<![a-z0-9])" + re.escape(term) + r"(?![a-z0-9])", title) is not None


def synonym_key(token):
    partner = SYNONYMS.get(token)
    return min(token, partner) if partner else token


def match_score(item, target, require_brand=True, require_quantity=True):
    if target.get("category"):
        return 1 if item.get("sellable", True) else -100
    name = ascii_text(item.get("name", ""))
    title = norm(name)
    brand_text = norm(item.get("brand", {}).get("name", ""))
    brands = [norm(b) for b in target["preferred_brands"] if norm(b)]

    def brand_matches(brand):
        first = brand.split()[0]
        return brand in brand_text or brand in title or (len(first) >= 4 and first not in BRAND_STOP and first in brand_text)

    if require_brand and brands and not any(brand_matches(b) for b in brands):
        return -100
    if not title:
        return -100
    target_text = norm(target["target_name"])
    tokens = [t for t in target_text.split() if t not in UNIT_WORDS and not t.isdigit()]
    groups = {}
    for token in tokens:
        groups.setdefault(synonym_key(token), set()).add(token)
        if token in SYNONYMS:
            groups[synonym_key(token)].add(SYNONYMS[token])
    hits = sum(1 for terms in groups.values() if any(has_term(title, t) for t in terms))
    if hits < min(2, len(groups)):
        return -100
    score = hits
    specs = quantity_specs(target) if require_quantity else []
    if specs:
        numbers = [float(x) for x in re.findall(r"\d+(?:\.\d+)?", name)]
        matched = False
        for low, high, unit in specs:
            for number in numbers:
                if low * 0.9 <= number <= high * 1.1:
                    matched = True
            if unit in ("l", "litre", "liter") and any(number >= 900 for number in numbers) and low <= 1 <= high:
                matched = True
        score += 2 if matched else -6
    if any(word in title for word in BAD_WORDS):
        score -= 5
    if "masala" not in target_text and "masala" in title:
        score -= 6
    if "milk" in target_text and "powder" not in target_text and "powder" in title:
        score -= 5
    return score


def strip_html(value):
    text = re.sub(r"<br\s*/?>", "\n", str(value or ""), flags=re.I)
    text = re.sub(r"</(p|div|li|tr)>", "\n", text, flags=re.I)
    text = re.sub(r"<[^>]+>", "", text)
    return re.sub(r"\s+", " ", html.unescape(text)).strip()


def body_field(body, label):
    pattern = r"(?mi)^" + re.escape(label) + r"[ \t]*[:\-]?[ \t]*([^\n]*)"
    match = re.search(pattern, body)
    if match:
        return re.sub(r"\s+", " ", match.group(1)).strip()
    match = re.search(r"(?i)" + re.escape(label) + r"[ \t]*[:\-]?[ \t]*([^\n]+)", body)
    return re.sub(r"\s+", " ", match.group(1)).strip() if match else ""


def classify_product(target_name, search_query, title=""):
    text = norm(" ".join(str(value or "") for value in (target_name, search_query, title)))
    categories = {}
    subcategories = {}
    for entry in CFG.get("categories", []):
        for key in (entry.get("code", ""), entry.get("id", "")):
            if key:
                categories[str(key)] = entry
    for entry in CFG.get("subcategories", []):
        for key in (entry.get("code", ""), entry.get("id", "")):
            if key:
                subcategories[str(key)] = entry
    rules = list(CFG.get("category_rules", []))
    matched = None
    for rule in rules:
        tokens = [norm(token) for token in rule.get("tokens", [])]
        tokens = [token for token in tokens if token]
        if any(has_term(text, token) for token in tokens):
            matched = rule
            break
    if matched is None:
        matched = next((rule for rule in rules if not rule.get("tokens")), {})
    category_code = str(matched.get("category_code", "") or "")
    subcategory_code = str(matched.get("subcategory_code", "") or "")
    category = categories.get(category_code, {})
    subcategory = subcategories.get(subcategory_code, {})
    category_name = str(category.get("name", "") or "")
    subcategory_name = str(subcategory.get("name", "") or "")
    category_id = str(category_code or category.get("id", "") or "")
    subcategory_id = str(subcategory_code or subcategory.get("id", "") or "")
    return {
        "category_code": category_code,
        "subcategory_code": subcategory_code,
        "category_id": category_id,
        "subcategory_id": subcategory_id,
        "category_name": category_name,
        "subcategory_name": subcategory_name,
        "category_internal_database_id": str(category.get("internal_database_id", category.get("db_id", "")) or ""),
        "subcategory_internal_database_id": str(subcategory.get("internal_database_id", subcategory.get("db_id", "")) or ""),
        "name": category_name,
        "id": category_id,
    }


def clean_description(value):
    text = strip_html(value)
    if norm(text).lower() in {norm(item) for item in UNAVAILABLE_VALUES}:
        return ""
    clauses = []
    for sentence in re.split(r"(?<=[.!?])\s+|\n+", text):
        for clause in re.split(r",\s*|;\s*", sentence):
            clause = clause.strip()
            if not clause:
                continue
            lower = clause.lower()
            if any(re.search(pattern, lower) for pattern in PROMO_PATTERNS) and not any(word in lower for word in REGULATORY_WORDS):
                continue
            cleaned = clause
            for pattern in PROMO_PATTERNS:
                cleaned = re.sub(pattern, " ", cleaned, flags=re.I)
            cleaned = re.sub(r"\s+", " ", cleaned).strip(" \t-:;,.|")
            if cleaned:
                clauses.append(cleaned)
    result = re.sub(r"\s+", " ", " ".join(clauses))
    result = re.sub(r"\s+([,;:.])", r"\1", result)
    return result.strip(" \t-:;,.|")


def normalize_unit(value):
    token = norm(value)
    return UNIT_ALIASES.get(token, token)


def normalize_quantity_text(value):
    return UNIT_PATTERN.sub(lambda match: match.group(1) + " " + normalize_unit(match.group(2)), ascii_text(value or "").strip())


def pack_fields(detail):
    detail = detail or {}
    variant_text = ascii_text(detail.get("variant", "")) + " " + ascii_text(detail.get("net_weight", ""))
    match = UNIT_PATTERN.search(variant_text)
    quantity_value = ascii_text(detail.get("quantity_value", "")).strip()
    if not quantity_value and match:
        quantity_value = match.group(1)
    quantity_unit = normalize_unit(detail.get("quantity_unit", "")) if detail.get("quantity_unit") else ""
    if not quantity_unit and match:
        quantity_unit = normalize_unit(match.group(2))
    fallback = " ".join(value for value in (quantity_value, quantity_unit) if value)
    variant = normalize_quantity_text(detail.get("variant", "")) or fallback
    net_weight = normalize_quantity_text(detail.get("net_weight", "")) or fallback
    unit = quantity_unit or normalize_unit(net_weight.split()[-1] if net_weight.split() else "")
    return {
        "Variant / Pack Size": variant,
        "Quantity Value": quantity_value,
        "Quantity Unit": quantity_unit,
        "Net Weight / Net Quantity": net_weight,
        "Unit": unit,
        "variant": variant,
        "quantity_value": quantity_value,
        "quantity_unit": quantity_unit,
        "net_weight": net_weight,
        "unit": unit,
    }


def api_configured():
    base = os.environ.get("GOKEZ_API_BASE_URL") or CFG.get("api_base_url", "")
    token = os.environ.get("GOKEZ_API_TOKEN") or CFG.get("api_token", "")
    return bool(str(base).strip() and str(token).strip())


def api_request(method, path, payload=None):
    base = os.environ.get("GOKEZ_API_BASE_URL") or CFG.get("api_base_url", "")
    token = os.environ.get("GOKEZ_API_TOKEN") or CFG.get("api_token", "")
    if not str(base).strip() or not str(token).strip():
        return None
    url = str(base).strip().rstrip("/") + "/" + str(path).lstrip("/")
    headers = {"Accept": "application/json", "Authorization": "Bearer " + str(token).strip()}
    data = None
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(url, data=data, headers=headers, method=str(method).upper())
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            body = response.read().decode("utf-8", errors="replace")
        return json.loads(body) if body.strip() else {}
    except Exception:
        return None


def extract_product_code(response):
    if not response:
        return ""
    if isinstance(response, str):
        return response.strip()
    if isinstance(response, (list, tuple)):
        for entry in response:
            code = extract_product_code(entry)
            if code:
                return code
        return ""
    if not isinstance(response, dict):
        return ""
    for key in ("productCode", "product_code", "productID", "productId", "product_id", "code", "id"):
        value = response.get(key)
        if isinstance(value, (str, int, float)) and str(value).strip():
            return str(value).strip()
    for key in ("data", "result", "mapping", "sourceMap", "item"):
        code = extract_product_code(response.get(key))
        if code:
            return code
    return ""


def lookup_source_mapping(source_name, source_product_id, source_key):
    params = urlencode({"sourceName": source_name, "sourceProductId": source_product_id, "sourceKey": source_key})
    return api_request("GET", "/admin/catalog/source-map?" + params)


def allocate_product_code(payload):
    return extract_product_code(api_request("POST", "/admin/catalog/source-map/allocate", payload))


def timestamp():
    return datetime.now().astimezone().isoformat(timespec="seconds")


async def prime_headers(page, query):
    captured = {"headers": {}, "filters": []}
    search_template = str(CFG.get("search_url_template", "") or "")
    search_url = search_template.format(query=quote(query)) if "{query}" in search_template else search_template

    def on_request(request):
        if SEARCH_API and SEARCH_API in request.url:
            if not captured["headers"]:
                captured["headers"] = request.headers
            filter_value = parse_qs(urlparse(request.url).query).get("f", [""])[0]
            if filter_value and filter_value not in captured["filters"]:
                captured["filters"].append(filter_value)

    page.on("request", on_request)
    try:
        for attempt in range(3):
            try:
                if search_url:
                    await page.goto(search_url, wait_until="domcontentloaded", timeout=60000)
            except Exception as error:
                print("Search page navigation retry", attempt + 1, repr(error))
                await page.wait_for_timeout(2000)
                continue
            for _ in range(20):
                if captured["headers"]:
                    break
                await page.wait_for_timeout(500)
            if captured["headers"] or not SEARCH_API:
                break
    finally:
        page.remove_listener("request", on_request)
    filters = list(dict.fromkeys(captured["filters"] + DEFAULT_FILTERS))
    return captured["headers"], filters


async def api_search(page, headers, filters, query):
    merged = {}
    if not SEARCH_API:
        return []
    for filter_value in filters:
        params = {"f": filter_value, "page_id": "*", "page_size": "50", "q": query}
        url = SEARCH_API + "?" + urlencode(params)
        try:
            response = await page.request.get(url, headers=headers, timeout=30000)
            if response.status != 200:
                continue
            data = await response.json()
            for item in data.get("items", []):
                if item.get("type") == "product" and item.get("sellable", True) and item.get("slug"):
                    merged.setdefault(item["slug"], item)
        except Exception as error:
            print("Search API error:", repr(error))
    return list(merged.values())


async def find_products(page, headers, filters, target, max_products=1):
    results = {}
    chosen = {}
    for level, (require_brand, require_quantity) in enumerate(((True, True), (False, True), (False, False))):
        found = {}
        for query in query_variants(target):
            items = results.get(query)
            if items is None:
                items = await api_search(page, headers, filters, query)
                results[query] = items
                print(f"  query '{query}': {len(items)} results")
            for item in items:
                score = match_score(item, target, require_brand, require_quantity)
                if score < 1:
                    continue
                slug = item.get("slug", "")
                if not slug:
                    continue
                previous = found.get(slug)
                if previous is None or score > previous["score"]:
                    found[slug] = {"item": item, "score": score, "query": query, "fallback": level}
        ranked = sorted(found.values(), key=lambda x: (x["score"], float(x["item"].get("rating") or 0), int(x["item"].get("attributes", {}).get("popularity") or 0)), reverse=True)
        for entry in ranked:
            chosen.setdefault(entry["item"]["slug"], entry)
            if len(chosen) >= max_products:
                break
        if len(chosen) >= max_products:
            break
    return list(chosen.values())


async def scrape_detail(page, chosen, target):
    item = chosen["item"]
    slug = item.get("slug", "")
    url = DETAIL_URL.format(slug=slug) if DETAIL_URL and "{slug}" in DETAIL_URL else str(item.get("url", "") or "")
    await page.goto(url, wait_until="domcontentloaded", timeout=60000)
    await page.wait_for_timeout(1500)
    body = await page.locator("body").inner_text()
    meta = await page.locator("meta").evaluate_all("""els => {
        let out={}; for(const e of els){const k=e.getAttribute('property')||e.getAttribute('name');
        const v=e.getAttribute('content'); if(k&&v)out[k]=v;} return out;
    }""")
    structured = {}
    scripts = await page.locator('script[type="application/ld+json"]').all_text_contents()
    for text in scripts:
        try:
            parsed = json.loads(text)
        except Exception:
            continue
        stack = [parsed]
        while stack:
            node = stack.pop()
            if isinstance(node, dict):
                if node.get("@type") in ("Product", "ProductGroup"):
                    structured = node
                stack.extend(node.values())
            elif isinstance(node, list):
                stack.extend(node)
    images = structured.get("image", [])
    if isinstance(images, str):
        images = [images]
    images = [u for u in images if isinstance(u, str) and u.startswith("http")]
    if not images:
        images = [m.get("url", "") for m in item.get("medias", []) if m.get("url", "").startswith("http")]
    images = list(dict.fromkeys(images))[:12]
    description = strip_html(structured.get("description", "") or meta.get("og:description", ""))
    disclaimer = ""
    if "Disclaimer" in description:
        description, disclaimer = [part.strip() for part in description.split("Disclaimer", 1)]
    price = item.get("price", {}) or {}
    effective = price.get("effective", {}).get("min", "")
    marked = price.get("marked", {}).get("min", "")
    discount = ""
    if effective and marked and float(marked) > float(effective):
        discount = f"{round((1 - float(effective) / float(marked)) * 100)}% OFF"
    if not discount:
        match = re.search(r"(\d+\s*%\s*OFF)", body, re.I)
        discount = match.group(1) if match else ""
    rating_match = re.search(r"(\d+(?:\.\d+)?)\s*([\d,]+)\s*ratings", body, re.I)
    rating = rating_match.group(1) if rating_match else (item.get("rating") or "")
    rating_count = rating_match.group(2) if rating_match else ""
    if not rating_count:
        rating_count = body_field(body, "Rating Count")
    brand = structured.get("brand", {})
    if isinstance(brand, dict):
        brand = brand.get("name", "")
    brand = brand or (item.get("brand", {}) or {}).get("name", "")
    veg = body_field(body, "Veg / Non-Veg")
    if not veg:
        food_type = (item.get("attributes", {}) or {}).get("food-type", "")
        veg = "Veg" if "green" in str(food_type).lower() else ("Non-Veg" if "non" in str(food_type).lower() else "")
    dimensions = " x ".join(x for x in [body_field(body, "Item Height"), body_field(body, "Item Length"), body_field(body, "Item Width")] if x)
    quantity_value = item.get("net-quantity-value")
    quantity_unit = item.get("net-quantity-unit") or ""
    variant = f"{quantity_value} {quantity_unit}".strip() if quantity_value else (item.get("net_quantity") or "")
    net_weight = body_field(body, "Net Weight")
    if not net_weight or net_weight == "2 gm":
        net_weight = variant or net_weight
    return {
        "title": structured.get("name") or meta.get("og:title") or item.get("name", ""),
        "short_description": strip_html(meta.get("og:description", "")) or description[:300],
        "full_description": description,
        "disclaimer": disclaimer,
        "brand": brand,
        "selling_price": effective or "",
        "mrp": marked or "",
        "discount": discount,
        "rating": rating,
        "rating_count": rating_count,
        "sold_by": body_field(body, "Sold By"),
        "country": body_field(body, "Country of Origin") or item.get("country_of_origin", ""),
        "manufacturer": body_field(body, "Manufacturer Name"),
        "manufacturer_address": body_field(body, "Manufacturer Address"),
        "article_id": body_field(body, "Article ID") or item.get("item_code", ""),
        "shelf_life": body_field(body, "Shelf Life"),
        "veg_nonveg": veg,
        "dimensions": dimensions,
        "net_weight": net_weight,
        "quantity_value": quantity_value or "",
        "quantity_unit": quantity_unit or "",
        "variant": variant or net_weight or target["target_name"],
        "url": url,
        "images": images,
    }


async def download_images(page, urls, folder, limit, name_base, audit=None, product_code="", source_name="", source_product_id=""):
    folder.mkdir(parents=True, exist_ok=True)
    saved = []
    max_image_bytes = int(CFG.get("max_image_bytes", 5242880))
    allowed_types = CFG.get("allowed_image_content_types", ["image/jpeg", "image/png", "image/webp"])
    for index, url in enumerate(urls[:limit], 1):
        path = None
        error = ""
        try:
            response = await page.request.get(url, timeout=30000)
            if not response.ok:
                error = "HTTP " + str(response.status)
            else:
                data = await response.body()
                if len(data) > max_image_bytes:
                    error = f"Image payload exceeds {max_image_bytes} bytes: {len(data)} bytes"
                elif len(data) < 2500:
                    error = "Image payload too small"
                else:
                    content_type = response.headers.get("content-type", "").lower().split(";", 1)[0].strip()
                    if content_type not in allowed_types:
                        error = f"Unsupported image content type: {content_type or 'unknown'}"
                    else:
                        ext = ".png" if content_type == "image/png" else ".webp" if content_type == "image/webp" else ".jpg"
                        path = folder / f"{name_base}_{index:02d}{ext}"
                        path.write_bytes(data)
                        saved.append(path)
        except Exception as download_error:
            error = repr(download_error)
            print("Image download error:", repr(download_error))
        if audit is not None:
        audit.append({
            "Product ID": product_code,
            "Source Name": "",
            "Source Product ID": "",
            "Source Image URL": "",
            "Image Sequence": index,
            "Image Type (Main / Gallery)": "Main" if index == 1 else "Gallery",
            "Local Image Path": str(path.relative_to(OUT)) if path else "",
            "Target Storage Path / Key": "",
            "Final Gokez Image URL": "",
            "Download Status": "Downloaded" if path else "Failed",
            "Upload Status": "Pending",
            "Error Details": error,
            "Timestamp": timestamp(),
        })
    return saved


COLS = [
    "Target Item", "Tier", "Selected Brand", "Product Name", "Variant / Pack Size", "MRP", "Selling Price", "Discount", "Rating", "Rating Count",
    "Product Showcase / Description", "Full Product Description", "Disclaimer", "Brand", "Sold By", "Country of Origin", "Manufacturer Name", "Manufacturer Address",
    "Article ID", "Shelf Life", "Veg / Non-Veg", "Dimensions", "Net Weight", "Product URL", "Image Count", "Main Image Filename", "Image Filenames",
    "Image Folder", "Main Image Path", "All Image Paths", "Image Download Status", "Scrape Status", "Notes",
]

PRODUCT_MASTER_HEADERS = [
    "Product ID", "Target Item", "Tier", "Product Name", "Brand", "Category ID", "Category Name",
    "Subcategory ID", "Subcategory Name", "Variant / Pack Size", "Quantity Value", "Quantity Unit",
    "Net Weight / Net Quantity", "Unit", "MRP", "Reference Selling Price", "Short Description",
    "Full Description", "Veg / Non-Veg", "Country of Origin", "Manufacturer Name", "Manufacturer Address",
    "Shelf Life", "Barcode / EAN", "Ingredients", "Nutritional Information", "Allergen Information",
    "Main Image URL", "Gallery Image URLs", "Source Name", "Source Product ID", "Source URL", "Approval Status",
]
IMAGE_AUDIT_HEADERS = [
    "Product ID", "Source Name", "Source Product ID", "Source Image URL", "Image Sequence",
    "Image Type (Main / Gallery)", "Local Image Path", "Target Storage Path / Key", "Final Gokez Image URL",
    "Download Status", "Upload Status", "Error Details", "Timestamp",
]
SCRAPE_AUDIT_HEADERS = [
    "Source Name", "Target Item", "Source Product ID", "Source URL", "Product Match", "Status",
    "Error Details", "Attempted At", "Completed At",
]
CATEGORY_MASTER_HEADERS = [
    "Category ID", "Category Name", "Category Description", "Internal Database ID (if available)",
    "Is Active", "Is Visible", "Display Order",
]
SUBCATEGORY_MASTER_HEADERS = [
    "Subcategory ID", "Subcategory Name", "Category ID", "Category Name",
    "Internal Database ID (if available)", "Is Active", "Display Order",
]
SHEET_HEADERS = [
    ("PRODUCT_MASTER", PRODUCT_MASTER_HEADERS),
    ("IMAGE_AUDIT", IMAGE_AUDIT_HEADERS),
    ("SCRAPE_AUDIT", SCRAPE_AUDIT_HEADERS),
    ("CATEGORY_MASTER", CATEGORY_MASTER_HEADERS),
    ("SUBCATEGORY_MASTER", SUBCATEGORY_MASTER_HEADERS),
]
PRODUCT_MASTER_WIDTHS = [16, 26, 12, 46, 22, 14, 24, 16, 24, 22, 14, 14, 24, 12, 12, 18, 50, 90, 16, 20, 32, 50, 18, 18, 40, 40, 32, 50, 60, 14, 22, 50, 18]
IMAGE_AUDIT_WIDTHS = [16, 14, 22, 55, 14, 22, 45, 30, 30, 18, 16, 45, 24]
SCRAPE_AUDIT_WIDTHS = [14, 28, 22, 50, 20, 18, 55, 24, 24]
CATEGORY_MASTER_WIDTHS = [16, 26, 50, 24, 14, 14, 14]
SUBCATEGORY_MASTER_WIDTHS = [18, 26, 16, 26, 24, 14, 14]


def read_existing_rows():
    path = OUT / "catalogue_data.csv"
    if not path.exists():
        return []
    with path.open(encoding="utf-8-sig") as stream:
        return list(csv.DictReader(stream))


def style_sheet(ws, widths):
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions
    for cell in ws[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="087A43")
        cell.alignment = Alignment(wrap_text=True, vertical="center")
    for index, width in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(index)].width = width
    for row in ws.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = Alignment(wrap_text=True, vertical="top")


def append_sheet(wb, name, headers, data, widths):
    ws = wb.create_sheet(name)
    ws.append(headers)
    for row in data:
        if isinstance(row, dict):
            ws.append([row.get(header, "") for header in headers])
        else:
            ws.append(list(row))
    style_sheet(ws, widths)
    return ws


def category_master_rows():
    rows = []
    for entry in CFG.get("categories", []):
        rows.append([
            entry.get("id", ""),
            entry.get("name", ""),
            entry.get("description", ""),
            entry.get("internal_database_id", entry.get("db_id", "")),
            "Yes" if entry.get("is_active", True) else "No",
            "Yes" if entry.get("is_visible", True) else "No",
            entry.get("display_order", ""),
        ])
    return rows


def subcategory_master_rows():
    category_names = {str(entry.get("id", "")): entry.get("name", "") for entry in CFG.get("categories", [])}
    rows = []
    for entry in CFG.get("subcategories", []):
        category_id = str(entry.get("category_id", ""))
        rows.append([
            entry.get("id", ""),
            entry.get("name", ""),
            category_id,
            category_names.get(category_id, ""),
            entry.get("internal_database_id", entry.get("db_id", "")),
            "Yes" if entry.get("is_active", True) else "No",
            entry.get("display_order", ""),
        ])
    return rows


def product_master_row(row):
    pack = pack_fields({
        "variant": row.get("Variant / Pack Size", ""),
        "net_weight": row.get("Net Weight", ""),
        "quantity_value": row.get("_quantity_value", ""),
        "quantity_unit": row.get("_quantity_unit", ""),
    })
    # Source image URLs are intentionally omitted from the master workbook.
    return [
        row.get("_product_code", ""),
        row.get("Target Item", ""),
        row.get("Tier", ""),
        row.get("Product Name", ""),
        row.get("Brand", ""),
        row.get("_category_id", ""),
        row.get("_category_name", ""),
        row.get("_subcategory_id", ""),
        row.get("_subcategory_name", ""),
        pack["Variant / Pack Size"],
        pack["Quantity Value"],
        pack["Quantity Unit"],
        pack["Net Weight / Net Quantity"],
        pack["Unit"],
        row.get("MRP", ""),
        row.get("Selling Price", ""),
        clean_description(row.get("Product Showcase / Description", "")),
        clean_description(row.get("Full Product Description", "")),
        row.get("Veg / Non-Veg", ""),
        row.get("Country of Origin", ""),
        row.get("Manufacturer Name", ""),
        row.get("Manufacturer Address", ""),
        row.get("Shelf Life", ""),
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        row.get("_approval_status", "Draft"),
    ]


def write_exports(rows, image_audit=None, scrape_audit=None):
    OUT.mkdir(exist_ok=True)
    with (OUT / "catalogue_data.csv").open("w", newline="", encoding="utf-8-sig") as stream:
        writer = csv.DictWriter(stream, fieldnames=COLS)
        writer.writeheader()
        for row in rows:
            writer.writerow({c: row.get(c, "") for c in COLS})
    wb = Workbook()
    wb.remove(wb.active)
    product_ws = append_sheet(wb, "PRODUCT_MASTER", PRODUCT_MASTER_HEADERS, [product_master_row(row) for row in rows], PRODUCT_MASTER_WIDTHS)
    append_sheet(wb, "IMAGE_AUDIT", IMAGE_AUDIT_HEADERS, image_audit or [], IMAGE_AUDIT_WIDTHS)
    append_sheet(wb, "SCRAPE_AUDIT", SCRAPE_AUDIT_HEADERS, scrape_audit or [], SCRAPE_AUDIT_WIDTHS)
    append_sheet(wb, "CATEGORY_MASTER", CATEGORY_MASTER_HEADERS, category_master_rows(), CATEGORY_MASTER_WIDTHS)
    append_sheet(wb, "SUBCATEGORY_MASTER", SUBCATEGORY_MASTER_HEADERS, subcategory_master_rows(), SUBCATEGORY_MASTER_WIDTHS)
    for row in product_ws.iter_rows(min_row=2):
        url_cell = row[31]
        if url_cell.value and str(url_cell.value).startswith("http"):
            url_cell.hyperlink = str(url_cell.value)
    wb.save(OUT / "Master_Catalogue.xlsx")


def parse_filter_values(values):
    tokens = []
    for value in values or []:
        for part in str(value).split(","):
            part = part.strip()
            if part:
                tokens.append(part)
    return {norm(part) for part in tokens}


def target_matches_filters(target, category_filter, subcategory_filter):
    if not category_filter and not subcategory_filter:
        return True
    classification = classify_product(target.get("target_name", ""), target.get("search_query", ""))
    category_values = {
        norm(classification.get("category_code", "")),
        norm(classification.get("category_id", "")),
        norm(classification.get("category_name", "")),
    }
    subcategory_values = {
        norm(classification.get("subcategory_code", "")),
        norm(classification.get("subcategory_id", "")),
        norm(classification.get("subcategory_name", "")),
    }
    if category_filter and category_values & category_filter:
        return True
    if subcategory_filter and subcategory_values & subcategory_filter:
        return True
    return False


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--extras-only", action="store_true")
    parser.add_argument("--target", type=str, default="")
    parser.add_argument("--headless", action="store_true")
    parser.add_argument("--category", action="append", default=[], help="Repeatable or comma-separated category IDs, codes or names")
    parser.add_argument("--subcategory", action="append", default=[], help="Repeatable or comma-separated subcategory IDs, codes or names")
    parser.add_argument("--all-categories", action="store_true", help="Run every category (default)")
    args = parser.parse_args()

    image_audit = []
    scrape_audit = []
    source_name = str(CFG.get("source_name", "GenericSource") or "GenericSource")
    category_filter = set()
    subcategory_filter = set()
    if not args.all_categories:
        category_filter = parse_filter_values(args.category)
        subcategory_filter = parse_filter_values(args.subcategory)

    base_targets = load_targets()
    extras = extra_targets()
    if args.extras_only:
        rows = read_existing_rows()
        targets = extras
        start_seq = len(rows) + 1
    else:
        rows = []
        targets = base_targets + extras
        start_seq = 1
    if args.target:
        targets = [t for t in targets if norm(t["target_name"]) == norm(args.target)]
    if category_filter or subcategory_filter:
        targets = [t for t in targets if target_matches_filters(t, category_filter, subcategory_filter)]
    if args.limit:
        targets = targets[:args.limit]
    if not targets:
        print("No targets configured")
        write_exports(rows, image_audit, scrape_audit)
        return

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=args.headless or CFG.get("headless", False))
        context = await browser.new_context(viewport={"width": 1440, "height": 1000})
        page = await context.new_page()
        headers, filters = await prime_headers(page, targets[0]["search_query"])
        print("Reference targets:", len(base_targets), "extra targets:", len(extras), "running:", len(targets))
        seq = start_seq
        for index, target in enumerate(targets, 1):
            attempted_at = timestamp()
            brand_label = ", ".join(target["preferred_brands"]) or "any brand"
            print(f"\n[{index}/{len(targets)}] {target['target_name']} | {brand_label}")
            max_products = int(CFG.get("extra_products_per_target", 10)) if target.get("multi") else 1
            try:
                chosen_list = await find_products(page, headers, filters, target, max_products)
                if not chosen_list:
                    print("No candidate found")
                    error_details = "No result matched this brand or category on the configured source"
                    rows.append({
                        "Target Item": target["target_name"], "Tier": target["tier"],
                        "Scrape Status": "No approved match", "Notes": error_details,
                        "_approval_status": "Pending Review", "_source_name": source_name,
                    })
                    scrape_audit.append({
                        "Source Name": "", "Target Item": target["target_name"],
                        "Source Product ID": "", "Source URL": "", "Product Match": "",
                        "Status": "No match", "Error Details": error_details,
                        "Attempted At": attempted_at, "Completed At": timestamp(),
                    })
                    write_exports(rows, image_audit, scrape_audit)
                    seq += 1
                    await page.wait_for_timeout(float(CFG.get("delay_seconds", 2.5)) * 1000)
                    continue
                for chosen in chosen_list:
                    item = chosen["item"]
                    notes = ""
                    if chosen["fallback"] == 1:
                        notes = "Preferred brand unavailable; selected nearest matching brand"
                    elif chosen["fallback"] == 2:
                        notes = "Exact preferred-brand pack unavailable; selected closest available variant"
                    print("Selected:", item.get("name"), "| score", chosen["score"], "| level", chosen["fallback"])
                    detail = await scrape_detail(page, chosen, target)
                    classification = classify_product(target["target_name"], target["search_query"], detail.get("title", ""))
                    source_product_id = detail.get("article_id") or detail.get("url") or item.get("item_code", "")
                    source_url = detail.get("url") or (DETAIL_URL.format(slug=item.get("slug", "")) if DETAIL_URL and "{slug}" in DETAIL_URL else "")
                    source_key = norm(f"{source_product_id} {detail.get('title', '')}")
                    uncertain = int(chosen.get("fallback", 0)) > 0
                    product_code = extract_product_code(lookup_source_mapping(source_name, source_product_id, source_key))
                    if not product_code:
                        product_code = allocate_product_code({
                            "categoryId": classification["category_code"],
                            "subcategoryId": classification["subcategory_code"],
                            "sourceName": source_name,
                            "sourceProductId": source_product_id,
                            "sourceUrl": source_url,
                            "sourceKey": source_key,
                            "uncertain": uncertain,
                        })
                    if not product_code:
                        notes = (notes + "; " if notes else "") + "Product code not allocated; manual review required"
                    approval_status = "Draft" if product_code and not uncertain else "Pending Review"
                    match_status = "Draft" if approval_status == "Draft" else "manual-review"
                    scrape_audit.append({
                        "Source Name": "", "Target Item": target["target_name"],
                        "Source Product ID": "", "Source URL": "",
                        "Product Match": product_code or "", "Status": match_status,
                        "Error Details": notes, "Attempted At": attempted_at, "Completed At": timestamp(),
                    })
                    selected_brand = next((b for b in target["preferred_brands"] if norm(b) in norm(detail["brand"] + " " + detail["title"])), "")
                    if not selected_brand and not target["preferred_brands"]:
                        selected_brand = detail["brand"]
                    folder = PRODUCTS / clean(f"GM-{seq:03d}_{target['target_name']}_{detail['title']}")
                    match = re.match(r"GM-\d+_(.+)", folder.name)
                    image_base = (match.group(1) if match else folder.name).rstrip("_")
                    image_paths = await download_images(
                        page, detail["images"], folder, int(CFG.get("max_images_per_product", 12)), image_base,
                        audit=image_audit, product_code=product_code or source_product_id,
                        source_name=source_name, source_product_id=source_product_id,
                    ) if CFG.get("download_images", True) else []
                    relpaths = [str(x.relative_to(OUT)) for x in image_paths]
                    rows.append({
                        "Target Item": target["target_name"], "Tier": target["tier"], "Selected Brand": selected_brand,
                        "Product Name": detail["title"], "Variant / Pack Size": detail["variant"], "MRP": detail["mrp"],
                        "Selling Price": detail["selling_price"], "Discount": detail["discount"], "Rating": detail["rating"],
                        "Rating Count": detail["rating_count"], "Product Showcase / Description": detail["short_description"],
                        "Full Product Description": detail["full_description"], "Disclaimer": detail["disclaimer"],
                        "Brand": detail["brand"], "Sold By": detail["sold_by"], "Country of Origin": detail["country"],
                        "Manufacturer Name": detail["manufacturer"], "Manufacturer Address": detail["manufacturer_address"],
                        "Article ID": detail["article_id"], "Shelf Life": detail["shelf_life"], "Veg / Non-Veg": detail["veg_nonveg"],
                        "Dimensions": detail["dimensions"], "Net Weight": detail["net_weight"], "Product URL": detail["url"],
                        "Image Count": len(image_paths), "Main Image Filename": image_paths[0].name if image_paths else "",
                        "Image Filenames": "; ".join(x.name for x in image_paths), "Image Folder": str(folder.relative_to(OUT)),
                        "Main Image Path": relpaths[0] if relpaths else "", "All Image Paths": "; ".join(relpaths),
                        "Image Download Status": "Downloaded" if image_paths else "No images saved", "Scrape Status": "Success",
                        "Notes": notes,
                        "_product_code": product_code,
                        "_category_id": classification["category_code"],
                        "_category_name": classification["category_name"],
                        "_subcategory_id": classification["subcategory_code"],
                        "_subcategory_name": classification["subcategory_name"],
                        "_approval_status": approval_status,
                        "_source_name": "",
                        "_source_product_id": "",
                        "_source_url": "",
                        "_source_images": [],
                        "_quantity_value": detail.get("quantity_value", ""),
                        "_quantity_unit": detail.get("quantity_unit", ""),
                    })
                    write_exports(rows, image_audit, scrape_audit)
                    seq += 1
            except Exception as error:
                print("ERROR:", repr(error))
                error_details = str(error)
                rows.append({
                    "Target Item": target["target_name"], "Tier": target["tier"],
                    "Scrape Status": "Error", "Notes": error_details,
                    "_approval_status": "Pending Review", "_source_name": source_name,
                })
                scrape_audit.append({
                    "Source Name": "", "Target Item": target["target_name"],
                    "Source Product ID": "", "Source URL": "", "Product Match": "",
                    "Status": "Error", "Error Details": error_details,
                    "Attempted At": attempted_at, "Completed At": timestamp(),
                })
                write_exports(rows, image_audit, scrape_audit)
                seq += 1
            await page.wait_for_timeout(float(CFG.get("delay_seconds", 2.5)) * 1000)
        await browser.close()
    write_exports(rows, image_audit, scrape_audit)
    print("\nFinished. Catalogue output:", OUT, "| rows:", len(rows))


if __name__ == "__main__":
    asyncio.run(main())
