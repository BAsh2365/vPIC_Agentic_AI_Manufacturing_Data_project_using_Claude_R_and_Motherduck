"""
Synthetic procure-to-pay finance data for the vehicle manufacturers in NHTSA vPIC.

Every manufacturer_id, make_id, model_id and country_id is a real id from the
vPIC Lite database (schema vpic), so the CSVs join to the mirrored tables:

    purchase_orders.manufacturer_id -> vpic.manufacturer.id
    purchase_orders.make_id         -> vpic.make.id
    po_lines.model_id               -> vpic.model.id
    suppliers.country_id            -> vpic.country.id
    cost_centers.manufacturer_id    -> vpic.manufacturer.id
    gl_entries.manufacturer_id      -> vpic.manufacturer.id

Dirty data is injected on purpose (nulls, typos, mixed date and number formats,
ids stored as text, orphan ids, duplicates). Every injected issue is written to
data_quality_log.csv so the cleaning in silver can be checked against it.

Usage:
    python generate_finance.py --ids vpic_ids.json --out finance_csv --pos 40000
Standard library only. Seeded, so reruns give identical files.
"""
from __future__ import annotations

import argparse
import csv
import json
import random
from datetime import date, timedelta
from pathlib import Path

SEED = 42
START, END = date(2022, 1, 1), date(2025, 12, 31)

# vPIC country ids (from vpic.country) used for supplier locations, with currency.
SUPPLIER_COUNTRIES = {
    6: ("UNITED STATES (USA)", "USD"), 12: ("MEXICO", "MXN"), 1: ("CANADA", "CAD"),
    2: ("GERMANY", "EUR"), 3: ("JAPAN", "JPY"), 15: ("SOUTH KOREA", "KRW"),
    8: ("CHINA", "CNY"), 36: ("INDIA", "INR"), 48: ("CZECH REPUBLIC", "CZK"),
    39: ("POLAND", "PLN"), 26: ("SPAIN", "EUR"), 9: ("ITALY", "EUR"),
    11: ("FRANCE", "EUR"), 5: ("UNITED KINGDOM (UK)", "GBP"), 30: ("THAILAND", "THB"),
    13: ("TURKEY", "TRY"), 32: ("HUNGARY", "HUF"), 33: ("SLOVAKIA", "EUR"),
    4: ("TAIWAN", "TWD"), 23: ("SWEDEN", "SEK"), 18: ("BRAZIL", "BRL"),
}
# Messy spellings a human might type for a country.
COUNTRY_VARIANTS = {
    "UNITED STATES (USA)": ["USA", "U.S.A.", "United States", "united states", "US", "Untied States"],
    "UNITED KINGDOM (UK)": ["UK", "U.K.", "United Kingdom", "Great Britain", "England"],
    "SOUTH KOREA": ["Korea", "Korea, Republic of", "S. Korea", "south korea"],
    "GERMANY": ["Deutschland", "Germnay", "germany"],
    "CZECH REPUBLIC": ["Czechia", "Czech Rep."],
    "MEXICO": ["México", "Mexcio"],
}
# Rough unit price ranges in USD by part category.
PART_CATEGORIES = {
    "Engine assembly": (2200, 7500), "Transmission": (1400, 4800), "Brake system": (90, 650),
    "Airbag module": (120, 480), "Seat belt assembly": (35, 160), "Battery pack": (4500, 14000),
    "Starter battery": (70, 220), "Tires": (60, 320), "Wheels": (80, 600),
    "Headlamp": (90, 900), "Wiring harness": (150, 1200), "ECU / electronics": (120, 1500),
    "Steering gear": (180, 900), "Suspension": (60, 700), "Exhaust system": (140, 1100),
    "Fuel system": (90, 700), "HVAC module": (200, 1300), "Body panel": (120, 1400),
    "Glass": (90, 650), "Interior trim": (25, 400), "Infotainment unit": (250, 1800),
    "Fasteners (box)": (8, 60), "Paint (litre)": (12, 70), "Sensors": (15, 260),
}
FX_TO_USD = {"USD": 1, "MXN": 0.055, "CAD": 0.74, "EUR": 1.08, "JPY": 0.0068, "KRW": 0.00074,
             "CNY": 0.14, "INR": 0.012, "CZK": 0.044, "PLN": 0.25, "GBP": 1.27, "THB": 0.028,
             "TRY": 0.031, "HUF": 0.0028, "TWD": 0.031, "SEK": 0.095, "BRL": 0.19}
SUPPLIER_WORDS = ["Precision", "Global", "Allied", "Pacific", "Northern", "Summit", "Apex", "Unity",
                  "Metro", "Delta", "Atlas", "Vector", "Keystone", "Pioneer", "Orion", "Sterling",
                  "Harbor", "Titan", "Evergreen", "Nova", "Crest", "Liberty", "Falcon", "Granite"]
SUPPLIER_TYPES = ["Components", "Automotive", "Industries", "Systems", "Manufacturing", "Parts",
                  "Technologies", "Metals", "Plastics", "Electronics", "Castings", "Rubber"]
SUFFIX = {"USA": "Inc.", "EUR": "GmbH", "JPY": "K.K.", "KRW": "Co., Ltd.", "CNY": "Co., Ltd.",
          "GBP": "Ltd", "MXN": "S.A. de C.V.", "CAD": "Ltd."}
DEPARTMENTS = ["Body shop", "Paint shop", "Powertrain", "Final assembly", "Quality", "Logistics"]
PO_STATUS = ["Approved", "Closed", "Open", "Cancelled", "Partially received"]
STATUS_TYPOS = {"Approved": ["Aprroved", "approved", "APPROVED "], "Closed": ["closed", "Closd"],
                "Open": ["open", "OPEN"], "Cancelled": ["Canceled", "cancelled"],
                "Partially received": ["Partial", "partially recieved"]}
GL_ACCOUNTS = {"5100": "Direct materials", "2100": "Accounts payable", "1000": "Cash",
               "1400": "Inventory - raw materials", "2150": "GR/IR clearing", "5150": "Freight in"}


class Mess:
    """Injects dirty values at small, fixed rates and logs each one."""

    def __init__(self, rng: random.Random):
        self.rng = rng
        self.log: list[dict] = []

    def hit(self, rate: float) -> bool:
        return self.rng.random() < rate

    def note(self, table: str, row_id: str, column: str, issue: str, value) -> None:
        self.log.append({"table": table, "row_id": row_id, "column": column,
                         "issue": issue, "dirty_value": value})

    def null(self, table, row_id, column, value, rate=0.02):
        if self.hit(rate):
            self.note(table, row_id, column, "null", "")
            return ""
        return value

    def typo(self, text: str) -> str:
        if len(text) < 4:
            return text
        i = self.rng.randrange(1, len(text) - 2)
        kind = self.rng.choice(["swap", "drop", "double", "case", "space"])
        if kind == "swap":
            return text[:i] + text[i + 1] + text[i] + text[i + 2:]
        if kind == "drop":
            return text[:i] + text[i + 1:]
        if kind == "double":
            return text[:i] + text[i] + text[i:]
        if kind == "case":
            return text.upper() if self.rng.random() < 0.5 else text.lower()
        return "  " + text + " "

    def date(self, table, row_id, column, d: date, rate=0.04) -> str:
        if self.hit(rate):
            fmt = self.rng.choice(["us", "eu_text", "bad"])
            if fmt == "us":
                v = d.strftime("%m/%d/%Y")
            elif fmt == "eu_text":
                v = d.strftime("%d-%b-%Y")
            else:
                v = f"{d.year}-02-30"
            self.note(table, row_id, column, f"date_format_{fmt}", v)
            return v
        return d.isoformat()

    def money(self, table, row_id, column, x: float, rate=0.03) -> str:
        if self.hit(rate):
            kind = self.rng.choice(["symbol", "comma_decimal", "negative"])
            if kind == "symbol":
                v = f"${x:,.2f}"
            elif kind == "comma_decimal":
                v = f"{x:.2f}".replace(".", ",")
            else:
                v = f"{-x:.2f}"
            self.note(table, row_id, column, f"amount_{kind}", v)
            return v
        return f"{x:.2f}"

    def id_text(self, table, row_id, column, v: int, valid: set[int], rate=0.02) -> str:
        if self.hit(rate):
            kind = self.rng.choice(["padded", "float", "orphan"])
            if kind == "padded":
                out = f" {v} "
            elif kind == "float":
                out = f"{v}.0"
            else:
                out = str(max(valid) + self.rng.randint(1000, 9000))
            self.note(table, row_id, column, f"id_{kind}", out)
            return out
        return str(v)


def rand_date(rng, a=START, b=END) -> date:
    return a + timedelta(days=rng.randrange((b - a).days + 1))


def write_csv(path: Path, rows: list[dict], fields: list[str]) -> None:
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(rows)
    print(f"{path.name:28s} {len(rows):>8,} rows")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--ids", required=True, help="vpic_ids.json of real vPIC ids")
    ap.add_argument("--out", required=True)
    ap.add_argument("--pos", type=int, default=40000, help="number of purchase orders")
    args = ap.parse_args()
    rng = random.Random(SEED)
    mess = Mess(rng)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    ids = json.loads(Path(args.ids).read_text())
    mfrs = ids["manufacturers"]
    mfr_ids = {m["id"] for m in mfrs}
    make_ids = {k["id"] for m in mfrs for k in m["makes"]}
    model_ids = {x["id"] for m in mfrs for k in m["makes"] for x in k["models"]}
    # Bigger makers buy more: weight by list order (vPIC WMI count order).
    weights = [1 / (i + 3) for i in range(len(mfrs))]

    # suppliers -----------------------------------------------------------
    suppliers = []
    country_ids = list(SUPPLIER_COUNTRIES)
    for i in range(1, 801):
        sid = f"SUP-{i:05d}"
        cid = rng.choice(country_ids)
        cname, cur = SUPPLIER_COUNTRIES[cid]
        name = f"{rng.choice(SUPPLIER_WORDS)} {rng.choice(SUPPLIER_TYPES)} {SUFFIX.get(cur, 'Ltd.')}"
        if mess.hit(0.06):
            dirty = mess.typo(name)
            mess.note("suppliers", sid, "supplier_name", "typo", dirty)
            name = dirty
        country_text = cname
        if cname in COUNTRY_VARIANTS and mess.hit(0.25):
            country_text = rng.choice(COUNTRY_VARIANTS[cname])
            mess.note("suppliers", sid, "country_name", "country_variant", country_text)
        suppliers.append({
            "supplier_id": sid,
            "supplier_name": name,
            "country_id": mess.null("suppliers", sid, "country_id", cid, 0.03),
            "country_name": country_text,
            "default_currency": cur,
            "payment_terms": rng.choice(["NET30", "NET45", "NET60", "NET90", "Net 30", "2/10 NET30"]),
            "primary_category": rng.choice(list(PART_CATEGORIES)),
            "tax_id": mess.null("suppliers", sid, "tax_id", f"TX{rng.randint(10**8, 10**9 - 1)}", 0.08),
            "created_at": mess.date("suppliers", sid, "created_at", rand_date(rng, date(2015, 1, 1), START)),
        })
    sup_currency = {s["supplier_id"]: s["default_currency"] for s in suppliers}
    sup_by_cat: dict[str, list[str]] = {}
    for s in suppliers:
        sup_by_cat.setdefault(s["primary_category"], []).append(s["supplier_id"])
    # duplicate a few suppliers with a near-identical name (classic master-data issue)
    for s in rng.sample(suppliers, 12):
        dup = dict(s, supplier_id=f"SUP-{len(suppliers) + 1:05d}",
                   supplier_name=s["supplier_name"].replace("Inc.", "Inc").replace("Ltd.", "Limited"))
        mess.note("suppliers", dup["supplier_id"], "supplier_id", "duplicate_supplier_of", s["supplier_id"])
        suppliers.append(dup)

    # cost centers ------------------------------------------------------------
    cost_centers = []
    cc_by_mfr: dict[int, list[str]] = {}
    for m in mfrs:
        for dep in rng.sample(DEPARTMENTS, rng.randint(2, 4)):
            ccid = f"CC-{m['id']}-{DEPARTMENTS.index(dep) + 1}"
            cost_centers.append({
                "cost_center_id": ccid,
                "manufacturer_id": m["id"],
                "cost_center_name": f"{m['name'].strip()[:40]} - {dep}",
                "department": dep,
                "plant_country_id": mess.null("cost_centers", ccid, "plant_country_id", m["country_id"] or "", 0.05),
                "annual_budget_usd": f"{rng.randint(2, 400) * 250000:.2f}",
            })
            cc_by_mfr.setdefault(m["id"], []).append(ccid)

    # purchase orders, lines, receipts, invoices, payments, gl -----------------
    pos, lines, receipts, invoices, payments, gl = [], [], [], [], [], []
    gl_n = 0

    def post(d: date, ccid, mfr_id, acct, debit, credit, src_type, src_id):
        nonlocal gl_n
        gl_n += 1
        gid = f"GL-{gl_n:08d}"
        gl.append({
            "gl_entry_id": gid, "entry_date": d.isoformat(), "manufacturer_id": mfr_id,
            "cost_center_id": mess.null("gl_entries", gid, "cost_center_id", ccid, 0.01),
            "account_code": acct, "account_name": GL_ACCOUNTS[acct],
            "debit": f"{debit:.2f}", "credit": f"{credit:.2f}",
            "source_type": src_type, "source_id": src_id,
        })

    line_n = rec_n = pay_n = 0
    for p in range(1, args.pos + 1):
        po = f"PO-{p:07d}"
        m = rng.choices(mfrs, weights)[0]
        mk = rng.choice(m["makes"])
        cat = rng.choice(list(PART_CATEGORIES))
        sid = rng.choice(sup_by_cat.get(cat) or [s["supplier_id"] for s in suppliers[:800]])
        cur = sup_currency[sid]
        od = rand_date(rng)
        status = rng.choices(PO_STATUS, [30, 45, 12, 5, 8])[0]
        status_text = status
        if mess.hit(0.04):
            status_text = rng.choice(STATUS_TYPOS[status])
            mess.note("purchase_orders", po, "po_status", "status_typo", status_text)
        ccid = rng.choice(cc_by_mfr[m["id"]])
        cur_text = cur
        if mess.hit(0.02):
            cur_text = rng.choice([cur.lower(), cur + " ", "US$" if cur == "USD" else cur[:2]])
            mess.note("purchase_orders", po, "currency", "currency_format", cur_text)
        pos.append({
            "po_number": po,
            "manufacturer_id": mess.id_text("purchase_orders", po, "manufacturer_id", m["id"], mfr_ids),
            "make_id": mess.null("purchase_orders", po, "make_id", mk["id"], 0.02),
            "supplier_id": sid,
            "cost_center_id": ccid,
            "order_date": mess.date("purchase_orders", po, "order_date", od),
            "currency": cur_text,
            "po_status": status_text,
            "buyer_email": mess.null("purchase_orders", po, "buyer_email",
                                     f"buyer{rng.randint(1, 60):02d}@example-oem.test", 0.05),
        })
        po_total = 0.0
        n_lines = rng.choices([1, 2, 3, 4, 5, 6, 8], [10, 20, 25, 20, 12, 8, 5])[0]
        for ln in range(1, n_lines + 1):
            line_n += 1
            lid = f"POL-{line_n:08d}"
            lcat = cat if ln == 1 else rng.choice(list(PART_CATEGORIES))
            lo, hi = PART_CATEGORIES[lcat]
            usd = rng.uniform(lo, hi)
            price = round(usd / FX_TO_USD[cur], 2)
            qty = rng.choice([10, 20, 25, 50, 100, 200, 250, 500, 1000])
            model = rng.choice(mk["models"])
            po_total += qty * price
            due = od + timedelta(days=rng.randint(7, 90))
            lines.append({
                "po_line_id": lid, "po_number": po, "line_no": ln,
                "model_id": mess.id_text("po_lines", lid, "model_id", model["id"], model_ids, 0.015),
                "part_category": lcat if not mess.hit(0.03) else mess.typo(lcat),
                "part_description": f"{lcat} for {mk['name'].title()} {model['name']}",
                "quantity": mess.null("po_lines", lid, "quantity", qty, 0.01),
                "unit_of_measure": rng.choice(["EA", "EA", "EA", "ea", "Each", "PC"]),
                "unit_price": mess.money("po_lines", lid, "unit_price", price),
                "requested_delivery_date": mess.date("po_lines", lid, "requested_delivery_date", due),
            })
            if status in ("Closed", "Partially received", "Approved") and rng.random() < 0.95:
                rec_n += 1
                rid = f"GR-{rec_n:08d}"
                rd = due + timedelta(days=rng.randint(-10, 35))
                recv = qty if status == "Closed" else int(qty * rng.choice([0.5, 0.8, 1.0]))
                rejected = rng.choice([0] * 18 + [1, 2, int(recv * 0.05)])
                receipts.append({
                    "receipt_id": rid, "po_line_id": lid,
                    "received_date": mess.date("goods_receipts", rid, "received_date", rd),
                    "qty_received": recv, "qty_rejected": rejected,
                    "warehouse": rng.choice(["WH-A", "WH-B", "WH-C", "wh-a", ""]),
                })
                if rd <= END:
                    post(rd, ccid, m["id"], "1400", recv * price * FX_TO_USD[cur], 0, "goods_receipt", rid)
                    post(rd, ccid, m["id"], "2150", 0, recv * price * FX_TO_USD[cur], "goods_receipt", rid)
        # invoice per PO that was received
        if status in ("Closed", "Partially received", "Approved") and rng.random() < 0.93:
            inv = f"INV-{p:07d}"
            idate = od + timedelta(days=rng.randint(20, 100))
            terms = rng.choice([30, 45, 60, 90])
            subtotal = round(po_total * rng.choice([1, 1, 1, 1, 0.98, 1.02]), 2)  # some price variance
            tax = round(subtotal * rng.choice([0, 0.07, 0.16, 0.19, 0.2]), 2)
            total = subtotal + tax
            invoices.append({
                "invoice_id": inv, "supplier_id": sid,
                "po_number": mess.null("invoices", inv, "po_number", po, 0.015),
                "invoice_date": mess.date("invoices", inv, "invoice_date", idate),
                "due_date": (idate + timedelta(days=terms)).isoformat(),
                "currency": cur, "subtotal": mess.money("invoices", inv, "subtotal", subtotal),
                "tax_amount": f"{tax:.2f}", "total_amount": f"{total:.2f}",
                "invoice_status": rng.choices(["Paid", "Open", "Disputed", "Paid"], [60, 25, 5, 10])[0],
            })
            usd_total = total * FX_TO_USD[cur]
            post(min(idate, END), ccid, m["id"], "2150", usd_total - tax * FX_TO_USD[cur], 0, "invoice", inv)
            post(min(idate, END), ccid, m["id"], "2100", 0, usd_total, "invoice", inv)
            post(min(idate, END), ccid, m["id"], "5100", tax * FX_TO_USD[cur], 0, "invoice", inv)
            if invoices[-1]["invoice_status"] == "Paid":
                pay_n += 1
                pid = f"PAY-{pay_n:07d}"
                pdate = idate + timedelta(days=terms + rng.randint(-15, 40))  # some paid late
                amt = total if rng.random() > 0.03 else round(total * 0.5, 2)  # a few partial payments
                payments.append({
                    "payment_id": pid, "invoice_id": inv, "supplier_id": sid,
                    "payment_date": mess.date("payments", pid, "payment_date", pdate),
                    "amount": mess.money("payments", pid, "amount", amt),
                    "currency": cur,
                    "payment_method": rng.choice(["ACH", "Wire", "Wire", "Check", "SEPA", "wire transfer"]),
                })
                if pdate <= END:
                    post(pdate, ccid, m["id"], "2100", amt * FX_TO_USD[cur], 0, "payment", pid)
                    post(pdate, ccid, m["id"], "1000", 0, amt * FX_TO_USD[cur], "payment", pid)

    # exact duplicate rows, the kind a double export creates
    for table, rows in (("po_lines", lines), ("payments", payments), ("goods_receipts", receipts)):
        for r in rng.sample(rows, max(1, len(rows) // 400)):
            rows.append(dict(r))
            key = next(iter(r))
            mess.note(table, r[key], key, "exact_duplicate_row", "")

    write_csv(out / "suppliers.csv", suppliers, list(suppliers[0]))
    write_csv(out / "cost_centers.csv", cost_centers, list(cost_centers[0]))
    write_csv(out / "purchase_orders.csv", pos, list(pos[0]))
    write_csv(out / "po_lines.csv", lines, list(lines[0]))
    write_csv(out / "goods_receipts.csv", receipts, list(receipts[0]))
    write_csv(out / "invoices.csv", invoices, list(invoices[0]))
    write_csv(out / "payments.csv", payments, list(payments[0]))
    write_csv(out / "gl_entries.csv", gl, list(gl[0]))
    write_csv(out / "data_quality_log.csv", mess.log, ["table", "row_id", "column", "issue", "dirty_value"])


if __name__ == "__main__":
    main()
