/* global describe, it, jsPDF, expect, loadGlobals, isNode, pdfContent */
describe("Module: html autoPaging 'text'", () => {
  if (
    (typeof isNode != "undefined" && isNode) ||
    navigator.userAgent.indexOf("Chrome") < 0
  ) {
    return;
  }
  beforeAll(loadGlobals);

  const MARGIN = 10;
  const PAGE_HEIGHT = 841.89;
  const PAGE_BOTTOM = PAGE_HEIGHT - MARGIN;
  const CONTENT_HEIGHT = PAGE_HEIGHT - 2 * MARGIN;
  const LINE_HEIGHT = 13;
  const TOLERANCE = 0.05;
  const ADDED_BG = "#c0dac4";
  const REMOVED_BG = "#e9b9bf";
  const BOX_BG = "#f3f6f7";

  // hidden, fixed container with a root opacity: a typical setup to render html into a report
  const DIFF_CONTAINER_CSS =
    "position: fixed; top: 0; left: 0; width: 490px; display: flex; opacity: 0.01; color: #333; " +
    `line-height: ${LINE_HEIGHT}px; font-family: monospace; font-size: 9px;`;

  function createDoc() {
    return new jsPDF({ unit: "pt", format: "a4", floatPrecision: 2 });
  }

  /**
   * Renders with a custom container and overlay, publishes resetContext2D and passes y as an absolute position
   * from the start of the document.
   */
  async function render(doc, markup, options = {}) {
    var {
      yPos = MARGIN,
      containerCss = DIFF_CONTAINER_CSS,
      autoPaging = "text",
      scale = 1,
      publishReset = true,
      didDrawPage
    } = options;
    var container = document.createElement("div");
    container.style.cssText = containerCss;
    container.innerHTML = markup;
    document.body.appendChild(container);
    var overlay = document.createElement("div");
    document.body.appendChild(overlay);

    try {
      if (publishReset) {
        doc.internal.events.publish("resetContext2D");
      }
      var currentPage = doc.getCurrentPageInfo().pageNumber;
      var endY = await doc.html(container, {
        y: (currentPage - 1) * CONTENT_HEIGHT + (yPos - MARGIN),
        x: 0,
        margin: [MARGIN, MARGIN, MARGIN, MARGIN],
        autoPaging,
        html2canvas: {
          scale,
          useCORS: true,
          logging: false,
          backgroundColor: null,
          cloneDisabled: true
        },
        container,
        overlay,
        didDrawPage
      });
      doc.setPage(doc.getNumberOfPages());
      return {
        endY,
        nextYPos: (endY % CONTENT_HEIGHT) + MARGIN,
        containerHeight: container.offsetHeight
      };
    } finally {
      document.body.removeChild(container);
    }
  }

  /** Characters of a page grouped by baseline, left to right: one entry per visual line. */
  function readLines(doc, exclude = () => false) {
    var lines = [];
    for (var page = 1; page <= doc.getNumberOfPages(); page++) {
      var texts = pdfContent
        .parsePage(doc, page)
        .texts.filter(item => !exclude(item, page))
        .sort((a, b) => a.y - b.y || a.x - b.x);
      var current = null;
      texts.forEach(item => {
        if (current && item.y - current.y <= 0.02) {
          current.items.push(item);
        } else {
          current = { page, y: item.y, items: [item] };
          lines.push(current);
        }
      });
    }
    lines.forEach(line => {
      line.items.sort((a, b) => a.x - b.x);
      line.text = line.items.map(item => item.text).join("");
    });
    return lines;
  }

  function findLine(lines, token) {
    var found = lines.filter(line => line.text.includes(token));
    expect(found.length)
      .withContext(`line with "${token}"`)
      .toEqual(1);
    return found[0];
  }

  /** every line is inside the page area, lines of a page are not closer than a line height */
  function expectLinesWithoutOverlap(
    lines,
    { contiguous = false, lineHeight = LINE_HEIGHT } = {}
  ) {
    var byPage = {};
    lines.forEach(line => {
      expect(line.y).toBeGreaterThan(MARGIN);
      expect(line.y).toBeLessThanOrEqual(PAGE_BOTTOM + TOLERANCE);
      (byPage[line.page] = byPage[line.page] || []).push(line.y);
    });
    Object.keys(byPage).forEach(page => {
      var ys = byPage[page].sort((a, b) => a - b);
      for (var i = 1; i < ys.length; i++) {
        var distance = ys[i] - ys[i - 1];
        if (contiguous) {
          expect(distance)
            .withContext(`page ${page}, line ${i}`)
            .toBeCloseTo(lineHeight, 1);
        } else {
          expect(distance)
            .withContext(`page ${page}, line ${i}`)
            .toBeGreaterThan(lineHeight - 2 * TOLERANCE);
        }
      }
    });
  }

  function expectDocumentOrder(lines, tokens) {
    var previous = -1;
    tokens.forEach(token => {
      var line = findLine(lines, token);
      var position = line.page * 10000 + line.y;
      expect(position)
        .withContext(token)
        .toBeGreaterThan(previous);
      previous = position;
    });
  }

  function shapesOfColor(doc, color) {
    var result = [];
    for (var page = 1; page <= doc.getNumberOfPages(); page++) {
      pdfContent
        .parsePage(doc, page)
        .shapes.filter(shape => shape.op === "f" && shape.color === color)
        .forEach(shape => {
          var range = pdfContent.visibleRange(shape);
          if (range) {
            result.push({ page, min: range.min, max: range.max });
          }
        });
    }
    return result;
  }

  function expectBarBehind(bars, line) {
    var behind = bars.filter(
      bar =>
        bar.page === line.page &&
        bar.min - TOLERANCE <= line.y &&
        bar.max + TOLERANCE >= line.y
    );
    expect(behind.length)
      .withContext(`bar behind "${line.text}"`)
      .toEqual(1);
  }

  /** the box background is split per page: every line is inside of it, it continues at the top of each page */
  function expectBoxAroundLines(doc, lines, endY, boxMarginTop = 0) {
    var parts = shapesOfColor(doc, pdfContent.fillColorOf(BOX_BG));
    expect(parts.length).toEqual(doc.getNumberOfPages());
    parts.forEach((part, index) => {
      expect(part.page).toEqual(index + 1);
      expect(part.min).toBeCloseTo(
        MARGIN + (index === 0 ? boxMarginTop : 0),
        1
      );
      expect(part.max).toBeLessThanOrEqual(PAGE_BOTTOM + TOLERANCE);
    });
    lines.forEach(line => {
      var part = parts[line.page - 1];
      expect(line.y).toBeGreaterThan(part.min);
      expect(line.y).toBeLessThan(part.max);
    });
    // the end y returned by html() is the bottom of the box on the last page
    expect(parts[parts.length - 1].max).toBeCloseTo(
      (endY % CONTENT_HEIGHT) + MARGIN,
      1
    );
  }

  function headerRow(index) {
    return (
      `<div style="display: flex; word-break: break-all">` +
      `<div style="width: 160px; min-width: 160px">key${index}:</div>` +
      `<div>val${index}; ` +
      `<span style="white-space: nowrap; background: ${ADDED_BG}">add${index};</span>` +
      ` ${"x".repeat(70)}<br>keep${index}=${"y".repeat(30)} ` +
      `<span style="white-space: nowrap; background: ${REMOVED_BG}; text-decoration: line-through">rem${index};</span>` +
      ` end${index};</div></div>`
    );
  }

  function headersMarkup(rowCount, marginTop = 0) {
    var rows = Array.from({ length: rowCount }, (_, index) =>
      headerRow(index)
    ).join("");
    return (
      `<div style="margin: ${marginTop}px 0 0; padding: 8px; background: ${BOX_BG}; border-radius: 5px">` +
      `${rows}</div>`
    );
  }

  describe("headers diff (unchanged text mixed with highlighted spans)", () => {
    // different offsets move the page boundaries to different positions inside the rows
    [0, 4, 9].forEach(marginTop => {
      it(`keeps every line together, highlights behind their text and the box around all lines (offset ${marginTop})`, async () => {
        var rowCount = 70;
        var doc = createDoc();
        var drawnPages = 0;

        var { endY } = await render(doc, headersMarkup(rowCount, marginTop), {
          didDrawPage: () => drawnPages++
        });

        var lines = readLines(doc);
        expect(doc.getNumberOfPages()).toBeGreaterThan(3);
        expectLinesWithoutOverlap(lines, { contiguous: true });

        var added = shapesOfColor(doc, pdfContent.fillColorOf(ADDED_BG));
        var removed = shapesOfColor(doc, pdfContent.fillColorOf(REMOVED_BG));
        expect(added.length).toEqual(rowCount);
        expect(removed.length).toEqual(rowCount);

        for (var i = 0; i < rowCount; i++) {
          var first = findLine(lines, `key${i}:`);
          expect(first.text).toContain(`val${i};`);
          expect(first.text).toContain(`add${i};`);
          expectBarBehind(added, first);

          var last = findLine(lines, `keep${i}=`);
          expect(last.text).toContain(`rem${i};`);
          expect(last.text).toContain(`end${i};`);
          expectBarBehind(removed, last);
        }
        expectDocumentOrder(
          lines,
          Array.from({ length: rowCount }, (_, index) => `key${index}:`)
        );
        expectBoxAroundLines(doc, lines, endY, marginTop);
        pdfContent.expectBalancedGraphicsState(doc);
        expect(drawnPages).toEqual(doc.getNumberOfPages() - 1);
        // a page boundary that falls between two lines needs no break
        expect(doc.context2d.textPageBreaks.length).toBeGreaterThan(0);
        expect(doc.context2d.textPageBreaks.length).toBeLessThanOrEqual(
          doc.getNumberOfPages() - 1
        );
      }, 120000);
    });

    it("starts the next section directly below the moved lines", async () => {
      var doc = createDoc();

      var first = await render(doc, headersMarkup(70));
      var second = await render(doc, "<div>next-section</div>", {
        yPos: first.nextYPos
      });

      var lines = readLines(doc);
      var lastRow = findLine(lines, "keep69=");
      var next = findLine(lines, "next-section");
      expect(next.page).toEqual(lastRow.page);
      expect(doc.getNumberOfPages()).toEqual(lastRow.page);
      // line height + the bottom padding of the box
      expect(next.y - lastRow.y).toBeCloseTo(LINE_HEIGHT + 8, 1);
      expect(second.endY).toBeGreaterThan(first.endY);
      pdfContent.expectBalancedGraphicsState(doc);
    }, 120000);

    it("does not reuse breaks of the previous render", async () => {
      var doc = createDoc();
      await render(doc, headersMarkup(70));
      expect(doc.getNumberOfPages()).toBeGreaterThan(3);

      await render(doc, "<div>short</div>", {
        yPos: MARGIN,
        publishReset: false
      });

      var lines = readLines(doc);
      var short = findLine(lines, "short");
      // not moved: the first line of a block at the top of the page
      expect(short.page).toEqual(doc.getNumberOfPages());
      expect(short.y).toBeLessThan(MARGIN + LINE_HEIGHT);
      expect(findLine(lines, "key0:").page).toEqual(1);
      expect(doc.context2d.textPageBreaks).toEqual([]);
    }, 120000);

    it("ignores breaks of the previous render in other paging modes", async () => {
      var doc = createDoc();
      await render(doc, headersMarkup(70));
      var pages = doc.getNumberOfPages();
      expect(pages).toBeGreaterThan(3);

      await render(doc, "<div>sliced</div>", {
        yPos: MARGIN,
        autoPaging: "slice",
        publishReset: false
      });

      expect(doc.getNumberOfPages()).toEqual(pages);
      var sliced = findLine(readLines(doc), "sliced");
      expect(sliced.page).toEqual(pages);
      expect(sliced.y).toBeLessThan(MARGIN + LINE_HEIGHT);
      expect(doc.context2d.textPageBreaks).toEqual([]);
    }, 120000);

    it("works for content that starts in the middle of a later page", async () => {
      var rowCount = 40;
      var doc = createDoc();
      doc.addPage();
      doc.addPage();
      var yPos = 300.7;

      var { endY } = await render(doc, headersMarkup(rowCount), { yPos });

      var lines = readLines(doc);
      expectLinesWithoutOverlap(lines, { contiguous: true });
      var first = findLine(lines, "key0:");
      expect(first.page).toEqual(3);
      expect(first.y).toBeGreaterThan(yPos);
      expect(first.y).toBeLessThan(yPos + 8 + LINE_HEIGHT);
      expect(doc.getNumberOfPages()).toBeGreaterThan(3);
      for (var i = 0; i < rowCount; i++) {
        var row = findLine(lines, `key${i}:`);
        expect(row.text).toContain(`add${i};`);
        expectBarBehind(
          shapesOfColor(doc, pdfContent.fillColorOf(ADDED_BG)),
          row
        );
      }
      // pages before the content are untouched
      expect(pdfContent.parsePage(doc, 1).texts).toEqual([]);
      expect(pdfContent.parsePage(doc, 2).shapes).toEqual([]);
      expect(endY).toBeGreaterThan(yPos);
      pdfContent.expectBalancedGraphicsState(doc);
    }, 120000);

    it("supports a scaled render", async () => {
      var rowCount = 70;
      var doc = createDoc();

      var { endY } = await render(doc, headersMarkup(rowCount), { scale: 0.5 });

      var lines = readLines(doc);
      expect(doc.getNumberOfPages()).toBeGreaterThan(1);
      expect(doc.context2d.textPageBreaks.length).toBeGreaterThan(0);
      expectLinesWithoutOverlap(lines, {
        contiguous: true,
        lineHeight: LINE_HEIGHT * 0.5
      });
      var added = shapesOfColor(doc, pdfContent.fillColorOf(ADDED_BG));
      expect(added.length).toEqual(rowCount);
      for (var i = 0; i < rowCount; i++) {
        var row = findLine(lines, `key${i}:`);
        expect(row.text).toContain(`add${i};`);
        expectBarBehind(added, row);
      }
      // the end y is in jsPDF units, not in CSS px
      expectBoxAroundLines(doc, lines, endY);
      pdfContent.expectBalancedGraphicsState(doc);
    }, 120000);
  });

  describe("body (pre-wrap lines, highlights and absolutely positioned markers)", () => {
    function bodyMarkup(lineCount) {
      var bodyLines = Array.from(
        { length: lineCount },
        (_, index) =>
          `line${index}: unchanged text before ` +
          `<span style="white-space: nowrap; background: ${ADDED_BG}">chg${index};</span> ` +
          `and after ${"z".repeat(60)}` +
          `<span style="position: absolute; margin-left: -6px; margin-top: -1px; color: red; font-size: 13px">I</span>`
      );
      return (
        `<div style="padding: 8px; background: ${BOX_BG}; border-radius: 5px; max-width: 100%">` +
        `<pre style="margin: 0; max-width: 100%; white-space: pre-wrap; word-break: break-all">${bodyLines.join(
          "\n"
        )}</pre></div>`
      );
    }

    it("keeps lines, highlights and markers together across page breaks", async () => {
      var lineCount = 90;
      var doc = createDoc();

      var { endY } = await render(doc, bodyMarkup(lineCount));

      var lines = readLines(doc);
      expect(doc.getNumberOfPages()).toBeGreaterThan(2);
      var anchors = lines.reduce(
        (all, line) =>
          all.concat(
            line.items
              .filter(item => item.text === "I")
              .map(item => ({ page: line.page, y: item.y }))
          ),
        []
      );
      expect(anchors.length).toEqual(lineCount);
      // markers use a bigger font, their baseline is checked against the other lines instead of a line cluster
      var textLines = lines.filter(line =>
        line.items.some(item => item.text !== "I")
      );
      textLines.forEach(line => {
        line.items = line.items.filter(item => item.text !== "I");
        line.text = line.items.map(item => item.text).join("");
      });
      expectLinesWithoutOverlap(textLines, { contiguous: true });

      var added = shapesOfColor(doc, pdfContent.fillColorOf(ADDED_BG));
      expect(added.length).toEqual(lineCount);
      for (var i = 0; i < lineCount; i++) {
        var line = findLine(textLines, `line${i}:`);
        expect(line.text).toContain(`chg${i};`);
        expectBarBehind(added, line);
      }
      anchors.forEach(anchor => {
        var nearest = Math.min.apply(
          null,
          textLines
            .filter(line => line.page === anchor.page)
            .map(line => Math.abs(line.y - anchor.y))
        );
        expect(nearest).toBeLessThan(2.5);
      });
      expectBoxAroundLines(doc, textLines, endY);
      pdfContent.expectBalancedGraphicsState(doc);
    }, 120000);
  });

  describe("side by side columns (hex view)", () => {
    it("keeps the columns aligned across page breaks", async () => {
      var lineCount = 160;
      var column = (prefix, style = "") =>
        `<pre style="margin: 0 10px 0 0; ${style}">${Array.from(
          { length: lineCount },
          (_, index) => `${prefix}${index}:`
        ).join("\n")}</pre>`;
      var doc = createDoc();

      await render(
        doc,
        `<div style="display: flex">${column("off")}${column("hex")}${column(
          "asc"
        )}</div>`
      );

      var lines = readLines(doc);
      expect(doc.getNumberOfPages()).toBeGreaterThan(2);
      expectLinesWithoutOverlap(lines, { contiguous: true });
      expect(lines.length).toEqual(lineCount);
      for (var i = 0; i < lineCount; i++) {
        var line = findLine(lines, `off${i}:`);
        expect(line.text).toContain(`hex${i}:`);
        expect(line.text).toContain(`asc${i}:`);
      }
      expectDocumentOrder(
        lines,
        Array.from({ length: lineCount }, (_, index) => `off${index}:`)
      );
    }, 120000);
  });

  describe("comments (paragraphs and bullet lists)", () => {
    it("moves bullets together with their lines", async () => {
      var itemCount = 60;
      var items = Array.from(
        { length: itemCount },
        (_, index) =>
          `<li style="line-height: ${LINE_HEIGHT}px">item${index}; ${"w".repeat(
            index % 3 === 0 ? 120 : 20
          )}</li>`
      ).join("");
      var doc = createDoc();

      await render(
        doc,
        `<p style="margin: 0 0 10px">intro paragraph</p>` +
          `<ul style="margin: 0; padding-left: 20px; list-style: disc">${items}</ul>`,
        {
          containerCss:
            "position: fixed; top: 0; left: 0; width: 490px; opacity: 0.01; color: #555; " +
            `line-height: ${LINE_HEIGHT}px; font-family: sans-serif; font-size: 12px`
        }
      );

      // html2canvas draws the bullets as text, left of the items
      var bullets = [];
      var lines = readLines(doc, (item, page) => {
        if (item.x > 15 && item.x < 26) {
          bullets.push({ page, y: item.y });
          return true;
        }
        return false;
      });
      expect(doc.getNumberOfPages()).toBeGreaterThan(1);
      expectLinesWithoutOverlap(lines);
      // the amount of bullets depends on the html2canvas version (one per text fragment), but each item has one
      // and none stays behind on a page without its text
      for (var i = 0; i < itemCount; i++) {
        var line = findLine(lines, `item${i};`);
        var near = bullets.filter(
          bullet => bullet.page === line.page && Math.abs(bullet.y - line.y) < 1
        );
        expect(near.length)
          .withContext(`bullet of item${i}`)
          .toBeGreaterThan(0);
      }
      bullets.forEach(bullet => {
        var near = lines.filter(
          line => line.page === bullet.page && Math.abs(line.y - bullet.y) < 2
        );
        expect(near.length)
          .withContext(`text line next to the bullet at ${bullet.y}`)
          .toBeGreaterThan(0);
      });
      expectDocumentOrder(
        lines,
        Array.from({ length: itemCount }, (_, index) => `item${index};`)
      );
    }, 120000);
  });

  describe("content that fits on one page", () => {
    it("is drawn exactly like in 'slice' mode", async () => {
      var markup = headersMarkup(15);
      var textDoc = createDoc();
      var sliceDoc = createDoc();

      await render(textDoc, markup);
      await render(sliceDoc, markup, { autoPaging: "slice" });

      expect(textDoc.getNumberOfPages()).toEqual(1);
      expect(sliceDoc.getNumberOfPages()).toEqual(1);
      var textPage = pdfContent.parsePage(textDoc, 1);
      var slicePage = pdfContent.parsePage(sliceDoc, 1);
      expect(textPage.texts.length).toBeGreaterThan(50);
      expect(textPage.texts).toEqual(slicePage.texts);
      expect(textPage.shapes.map(shape => [shape.color, shape.minY])).toEqual(
        slicePage.shapes.map(shape => [shape.color, shape.minY])
      );
      expect(textDoc.context2d.textPageBreaks).toEqual([]);
    }, 120000);
  });
});
