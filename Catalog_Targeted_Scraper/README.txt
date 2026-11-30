Targeted Catalogue Scraper — Mac only
======================================

This package is a generic, targeted catalogue collector for Gokez MART.

It reads reference products, preferred brands, search queries and tiers from
Gokez_MART_40_Grocery_Items_Reference.xlsx (sheet "40 Items"). config.json controls runtime
settings such as source name, delay, image downloads and headless mode.

Searching uses the configured source search endpoint/page. The browser may need to stay
visible depending on the source. The scraper first tries the reference brand and pack
size, then other brands, then other pack sizes; fallback selections are labelled in the
Notes column. It does NOT scrape the whole catalogue and is not a verified live
sales-ranking system.

SETUP (Mac)
1. Extract this ZIP.
2. Open Terminal and cd into the extracted folder.
3. Run:
   python3 -m pip install -r requirements.txt
   python3 -m playwright install chromium
4. Run:
   ./run_mac.sh
   (or: python3 scraper.py)

To append the configured extra brands/categories (10 products each) to the existing
catalogue, run:
   python3 scraper.py --extras-only

To run only one extra target, add --target, for example:
   python3 scraper.py --extras-only --target "Cold drink"

The browser is visible by default. If the source requires location selection, handle it manually.
Do not attempt to bypass CAPTCHA, login restrictions, or access controls.

CATEGORY FILTERS
All categories are scraped by default. --all-categories makes this explicit and can be
used to ignore other filters. --category and --subcategory are repeatable and also accept
comma-separated values. Each value may be a category/subcategory ID, code or name. Targets
are filtered before scraping with classify_product(); is_visible is never used to filter.
   python3 scraper.py --category CAT-DAI
   python3 scraper.py --category "Grocery,Spices & Masalas"
   python3 scraper.py --subcategory SUB-DAI-MIL,SUB-SNB-BEV
   python3 scraper.py --all-categories

CENTRAL API AND PRODUCT CODES
The scraper looks up an existing Gokez product code by sourceName, sourceProductID and
sourceKey, and only calls the allocate endpoint when no mapping exists. Set these
environment variables (they override the empty values in config.json):
   GOKEZ_API_BASE_URL   base URL, for example https://gokez.example.com
   GOKEZ_API_TOKEN      bearer token used in the Authorization header
Example:
   GOKEZ_API_BASE_URL=https://gokez.example.com GOKEZ_API_TOKEN=<token> python3 scraper.py
No real token is stored in config.json or in any output file.

APPROVAL STATUS
PRODUCT_MASTER Approval Status is Draft when a product code was reused/allocated and the
match used the preferred brand and pack. It is Pending Review when a fallback match was
used or the API is unavailable/unconfigured. SCRAPE_AUDIT Status is Draft or manual-review
for matched products, and No match or Error for failed attempts.

OUTPUT
Catalogue_Output/Master_Catalogue.xlsx contains exactly five sheets in this order:
  1. PRODUCT_MASTER      33-column central product master
  2. IMAGE_AUDIT         one row per downloaded source image
  3. SCRAPE_AUDIT        one row per target attempt, including no-match and error attempts
  4. CATEGORY_MASTER     category master from config.json
  5. SUBCATEGORY_MASTER  subcategory master from config.json
Catalogue_Output/catalogue_data.csv is the unchanged legacy 32-column export.
Catalogue_Output/Products/<one folder per selected product>/gallery images

Only JPEG, PNG and WebP images are accepted, up to 5 MB each and up to 12 images per
product. Source bytes are saved unchanged with the matching .jpg, .png or .webp extension.

Current catalogue: 193 rows (40 reference targets + 153 extra products) and 191 product
image folders. Folder names use GM_<running number>_<product slug>. Inside each folder,
images are named <product slug>_01.<ext>, <product slug>_02.<ext>, and so on, where <ext>
is jpg, png or webp from the source image. The only rows without folders are the two
unmatched egg pack targets.

IMPORTANT
Source page structure may change and may restrict automated access. This starter uses
heuristics and cannot guarantee every field or every gallery image is captured. Verify
the output before using it for Gokez Mart. It skips targets if it cannot find a configured
preferred-brand match instead of silently selecting a different brand.

EXCEL FIELDS
PRODUCT_MASTER has exactly these 33 headers, in order: Product ID, Target Item, Tier,
Product Name, Brand, Category ID, Category Name, Subcategory ID, Subcategory Name,
Variant / Pack Size, Quantity Value, Quantity Unit, Net Weight / Net Quantity, Unit,
MRP, Reference Selling Price, Short Description, Full Description, Veg / Non-Veg,
Country of Origin, Manufacturer Name, Manufacturer Address, Shelf Life, Barcode / EAN,
Ingredients, Nutritional Information, Allergen Information, Main Image URL,
Gallery Image URLs, Source Name, Source Product ID, Source URL, Approval Status.
Main Image URL and Gallery Image URLs may contain original source image URLs if the source
provides them. For manual/import use, you can leave these blank and upload local images
instead. Barcode / EAN, Ingredients, Nutritional Information and Allergen Information are
left blank when unavailable.

IMAGE_AUDIT headers: Product ID, Source Name, Source Product ID, Source Image URL,
Image Sequence, Image Type (Main / Gallery), Local Image Path, Target Storage Path / Key,
Final Gokez Image URL, Download Status, Upload Status, Error Details, Timestamp.
SCRAPE_AUDIT headers: Source Name, Target Item, Source Product ID, Source URL,
Product Match, Status, Error Details, Attempted At, Completed At.
CATEGORY_MASTER headers: Category ID, Category Name, Category Description,
Internal Database ID (if available), Is Active, Is Visible, Display Order.
SUBCATEGORY_MASTER headers: Subcategory ID, Subcategory Name, Category ID, Category Name,
Internal Database ID (if available), Is Active, Display Order.

PRICING
MRP and Reference Selling Price are source reference values only. No Gokez merchant or
store pricing is written by this scraper.

PRODUCT DESCRIPTION
Short Description and Full Description are cleaned with clean_description(): promotional
wording, CTAs and offer language are removed while manufacturer and regulatory sentences
are preserved. Page layouts vary, so this field may still require manual verification.
The legacy catalogue_data.csv keeps the original raw descriptions.
