/*
  unit-content-loader.js
  ------------------------------------------------------------------
  Shared by every page in every unit. Each page sets TWO constants
  BEFORE including this script:

      <script>
        const PAGE_KEY = "geography";
        const SHEET_CSV_URL = "https://docs.google.com/.../pub?gid=...&single=true&output=csv";
      </script>
      <script src="unit-content-loader.js"></script>

  The HTML page just needs ONE empty container to receive everything:

      <main id="page-content"></main>

  Requires PapaParse (loaded via CDN) to be present on the page.

  SHEET COLUMNS
  ------------------------------------------------------------------
  page | tag | level | class | order | alt | content

    page    -> which page this row belongs to (matches PAGE_KEY)
    tag     -> the raw HTML tag to create: h1, h2, h3, p, img, li,
               dt, dd, tr, hr, blockquote, etc. Two special values,
               div-start and div-end, open/close a wrapper <div> --
               see WRAPPER DIVS below.
    level   -> optional. "standard" or "easy" -- adds the
               standard-reading/easy-reading class used by your
               reading-level toggle.
    class   -> optional CSS class. ALSO used as a grouping key for
               li / dt+dd / tr rows, and to style div-start wrappers.
    order   -> a single running sequence number for the WHOLE page,
               top to bottom. Row 1 is the first thing on the page,
               row 2 is next, and so on.
    alt     -> alt text, only used when tag = img.
    content -> the actual text/HTML/URL. For "tr" rows, pipe-separate
               cells: "cell1|cell2|cell3".

  GROUPING RULES (how lists & tables get built with no pre-made
  containers in the HTML)
  ------------------------------------------------------------------
    li rows  -> every row sharing the same "class" value is appended
                into ONE auto-created <ul> with that class.
    dt/dd    -> every row sharing the same "class" value is appended
                into ONE auto-created <dl> with that class.
    tr rows  -> every row sharing the same "class" value belongs to
                ONE auto-created <table>. The FIRST tr row in that
                group becomes the header row (rendered as <th> cells
                inside <thead>); every tr after that becomes a normal
                data row (rendered as <td> cells inside <tbody>).

  WRAPPER DIVS (grouping a mix of different elements into one <div>,
  e.g. a styled "card" containing a heading + paragraph + image)
  ------------------------------------------------------------------
    A row with tag = "div-start" opens a new <div> (using "class" for
    its CSS class) and every row after it is appended INSIDE that div,
    until a matching tag = "div-end" row closes it. Div-start/div-end
    pairs can be nested. Example:

        geography, div-start, , region-card, 21, ,
        geography, h2,        , ,            22, , Comparing the Three Regions
        geography, p,          standard, ,   23, , ...
        geography, img,        , ,           24, alt text, https://...
        geography, div-end,    , ,           25, ,

    div-start/div-end rows don't need a "content" value.

  Everything else (h1-h6, p, img, hr, blockquote, span, etc.) is just
  appended to the current container in order, no grouping needed.

  Your existing reading-level toggle script and Google Translate
  widget don't need to change at all -- they just operate on the DOM
  after this script has populated it.
*/

(function () {
  if (typeof PAGE_KEY === "undefined" || !PAGE_KEY) {
    console.error("unit-content-loader.js: PAGE_KEY is not set on this page.");
    return;
  }
  if (typeof SHEET_CSV_URL === "undefined" || !SHEET_CSV_URL) {
    console.error("unit-content-loader.js: SHEET_CSV_URL is not set on this page.");
    return;
  }

  const root = document.getElementById("page-content");
  if (!root) {
    console.error('unit-content-loader.js: no element with id="page-content" found on this page.');
    return;
  }

  fetch(SHEET_CSV_URL)
    .then((res) => res.text())
    .then((csv) => {
      const parsed = Papa.parse(csv, {
        header: true,
        skipEmptyLines: true,
        transformHeader: (h) => h.trim().toLowerCase(),
        transform: (v) => (typeof v === "string" ? v.trim() : v),
      });

      const rows = parsed.data
        .filter((r) => (r.page || "") === PAGE_KEY)
        .sort((a, b) => Number(a.order || 0) - Number(b.order || 0));

      if (rows.length === 0) {
        console.warn(
          'unit-content-loader.js: no rows matched PAGE_KEY "' +
            PAGE_KEY +
            '". Check the sheet tab has a "page" column with this exact value.'
        );
      }

      const listGroups = {}; // class -> <ul>
      const dlGroups = {}; // class -> <dl>
      const tableGroups = {}; // class -> { table, thead, tbody, headerDone }
      const containerStack = [root]; // top of stack = where new elements get appended

      function currentContainer() {
        return containerStack[containerStack.length - 1];
      }

      rows.forEach((row) => renderRow(row));

      if (containerStack.length > 1) {
        console.warn(
          "unit-content-loader.js: one or more div-start rows were never closed with a matching div-end for page \"" +
            PAGE_KEY +
            '".'
        );
      }

      function renderRow(row) {
        const tag = (row.tag || "").trim().toLowerCase();
        if (!tag) {
          console.warn("unit-content-loader.js: row is missing a tag", row);
          return;
        }

        if (tag === "div-start") return openDiv(row);
        if (tag === "div-end") return closeDiv();
        if (tag === "li") return appendListItem(row);
        if (tag === "dt" || tag === "dd") return appendDlItem(row, tag);
        if (tag === "tr") return appendTableRow(row);

        // Default: a plain leaf element appended to the current container.
        const el = document.createElement(tag);
        applyClasses(el, row);
        if (tag === "img") {
          el.src = row.content || "";
          if (row.alt) el.alt = row.alt;
        } else {
          el.innerHTML = row.content || "";
        }
        currentContainer().appendChild(el);
      }

      function openDiv(row) {
        const div = document.createElement("div");
        if (row.class) div.className = row.class;
        currentContainer().appendChild(div);
        containerStack.push(div);
      }

      function closeDiv() {
        if (containerStack.length === 1) {
          console.warn("unit-content-loader.js: div-end row with no matching div-start.");
          return;
        }
        containerStack.pop();
      }

      function applyClasses(el, row) {
        const classes = [];
        const level = (row.level || "").trim();
        if (level === "standard") classes.push("standard-reading");
        else if (level === "easy") classes.push("easy-reading");
        else if (level) classes.push(level);
        if (row.class) classes.push(row.class);
        if (classes.length) el.className = classes.join(" ");
      }

      function appendListItem(row) {
        const groupKey = row.class || "";
        let ul = listGroups[groupKey];
        if (!ul) {
          ul = document.createElement("ul");
          if (row.class) ul.className = row.class;
          currentContainer().appendChild(ul);
          listGroups[groupKey] = ul;
        }
        const li = document.createElement("li");
        li.innerHTML = row.content || "";
        ul.appendChild(li);
      }

      function appendDlItem(row, tag) {
        const groupKey = row.class || "";
        let dl = dlGroups[groupKey];
        if (!dl) {
          dl = document.createElement("dl");
          if (row.class) dl.className = row.class;
          currentContainer().appendChild(dl);
          dlGroups[groupKey] = dl;
        }
        const el = document.createElement(tag);
        el.innerHTML = row.content || "";
        dl.appendChild(el);
      }

      function appendTableRow(row) {
        const groupKey = row.class || "";
        let group = tableGroups[groupKey];
        if (!group) {
          const table = document.createElement("table");
          const thead = document.createElement("thead");
          const tbody = document.createElement("tbody");
          table.appendChild(thead);
          table.appendChild(tbody);
          if (row.class) table.className = row.class;
          currentContainer().appendChild(table);
          group = tableGroups[groupKey] = { table, thead, tbody, headerDone: false };
        }
        const cells = (row.content || "").split("|").map((s) => s.trim());
        const tr = document.createElement("tr");
        if (!group.headerDone) {
          cells.forEach((c) => {
            const th = document.createElement("th");
            th.innerHTML = c;
            tr.appendChild(th);
          });
          group.thead.appendChild(tr);
          group.headerDone = true;
        } else {
          cells.forEach((c) => {
            const td = document.createElement("td");
            td.innerHTML = c;
            tr.appendChild(td);
          });
          group.tbody.appendChild(tr);
        }
      }
    })
    .catch((err) => console.error("unit-content-loader.js: failed to load sheet content", err));
})();
