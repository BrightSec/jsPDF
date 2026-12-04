/* global describe, it, jsPDF, expect, loadGlobals, pdfContent */
describe("Module: Context2D autoPaging 'text' layout-based page breaks", () => {
  beforeAll(loadGlobals);

  const MARGIN = 10;
  const PAGE_HEIGHT = 841.89;
  const CONTENT_HEIGHT = PAGE_HEIGHT - 2 * MARGIN;
  const PAGE_BOTTOM = PAGE_HEIGHT - MARGIN;
  const PNG =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";

  function createDoc(margin = MARGIN) {
    var doc = new jsPDF({
      orientation: "p",
      unit: "pt",
      format: "a4",
      floatPrecision: 2
    });
    doc.internal.events.publish("resetContext2D");
    var ctx = doc.context2d;
    ctx.autoPaging = "text";
    ctx.posX = 0;
    ctx.posY = 0;
    ctx.margin = [margin, margin, margin, margin];
    return doc;
  }

  function getTexts(doc, pageNumber) {
    var texts = {};
    pdfContent.parsePage(doc, pageNumber).texts.forEach(item => {
      texts[item.text.trim()] = item.y;
    });
    return texts;
  }

  function getShapes(doc, pageNumber, op) {
    return pdfContent
      .parsePage(doc, pageNumber)
      .shapes.filter(shape => shape.op === (op || "f"));
  }

  function expectRange(range, min, max) {
    expect(range).not.toBeNull();
    expect(range.min).toBeCloseTo(min, 1);
    expect(range.max).toBeCloseTo(max, 1);
  }

  // deterministic pseudo random numbers (mulberry32)
  function createRandom(seed) {
    return function() {
      seed = (seed + 0x6d2b79f5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  describe("computeTextPageBreaks()", () => {
    it("returns no breaks without lines", () => {
      var doc = createDoc();
      expect(doc.context2d.computeTextPageBreaks([], [])).toEqual([]);
      expect(doc.context2d.textPageBreaks).toEqual([]);
    });

    it("breaks at the top of a line crossing the page boundary", () => {
      var doc = createDoc();
      var breaks = doc.context2d.computeTextPageBreaks([100, 800], [115, 830]);

      expect(breaks.length).toEqual(1);
      expect(breaks[0].y).toEqual(800);
      expect(breaks[0].shift).toBeCloseTo(CONTENT_HEIGHT - 800, 6);
      expect(doc.context2d.textPageBreaks).toBe(breaks);
    });

    it("uses the highest top of all lines crossing the boundary", () => {
      var doc = createDoc();
      var breaks = doc.context2d.computeTextPageBreaks([805, 800], [830, 825]);

      expect(breaks.length).toEqual(1);
      expect(breaks[0].y).toEqual(800);
    });

    it("breaks at the shared top of lines with different heights", () => {
      var doc = createDoc();
      var breaks = doc.context2d.computeTextPageBreaks(
        [800, 800, 800],
        [813, 830, 826]
      );

      expect(breaks.length).toEqual(1);
      expect(breaks[0].y).toEqual(800);
    });

    it("does not break when lines end above the boundary", () => {
      var doc = createDoc();
      expect(doc.context2d.computeTextPageBreaks([790], [821])).toEqual([]);
    });

    it("does not break for a line ending exactly on the boundary", () => {
      var doc = createDoc();
      expect(
        doc.context2d.computeTextPageBreaks(
          [CONTENT_HEIGHT - 13],
          [CONTENT_HEIGHT]
        )
      ).toEqual([]);
    });

    it("does not break for a line starting exactly on the boundary", () => {
      var doc = createDoc();
      expect(
        doc.context2d.computeTextPageBreaks(
          [CONTENT_HEIGHT],
          [CONTENT_HEIGHT + 13]
        )
      ).toEqual([]);
    });

    it("ignores rounding noise at the boundary but not a real overlap", () => {
      var doc = createDoc();
      expect(
        doc.context2d.computeTextPageBreaks(
          [CONTENT_HEIGHT - 13],
          [CONTENT_HEIGHT + 0.00005]
        )
      ).toEqual([]);
      expect(
        doc.context2d.computeTextPageBreaks(
          [CONTENT_HEIGHT - 13],
          [CONTENT_HEIGHT + 0.01]
        ).length
      ).toEqual(1);
    });

    it("does not move a line taller than a page", () => {
      var doc = createDoc();
      expect(doc.context2d.computeTextPageBreaks([5], [900])).toEqual([]);
    });

    it("gives every page a full line when lines are nearly as tall as a page", () => {
      var doc = createDoc();
      var lineHeight = CONTENT_HEIGHT - 1;
      var tops = [];
      var bottoms = [];
      // each line crosses the boundary after the previous one: one line per page
      for (var i = 0; i < 20; i++) {
        tops.push(i * (lineHeight - 0.5) + 400);
        bottoms.push(i * (lineHeight - 0.5) + 400 + lineHeight);
      }

      var breaks = doc.context2d.computeTextPageBreaks(tops, bottoms);

      expect(breaks.length).toBeGreaterThan(15);
      for (var b = 1; b < breaks.length; b++) {
        expect(breaks[b].y).toBeGreaterThan(breaks[b - 1].y);
        expect(breaks[b].shift).toBeGreaterThan(breaks[b - 1].shift);
      }
    });

    it("moves a line that starts above the break line but has its middle below it", () => {
      var doc = createDoc();
      // the first line crosses the boundary, the second one ends exactly on it and starts above the first one
      var breaks = doc.context2d.computeTextPageBreaks(
        [CONTENT_HEIGHT - 10, CONTENT_HEIGHT - 15],
        [CONTENT_HEIGHT + 10, CONTENT_HEIGHT]
      );

      expect(breaks.length).toEqual(1);
      expect(breaks[0].y).toEqual(CONTENT_HEIGHT - 15);
      expect(breaks[0].shift).toBeCloseTo(15, 6);
    });

    it("pulls the break up through a chain of such lines", () => {
      var doc = createDoc();
      var breaks = doc.context2d.computeTextPageBreaks(
        [CONTENT_HEIGHT - 10, CONTENT_HEIGHT - 16, CONTENT_HEIGHT - 22],
        [CONTENT_HEIGHT + 10, CONTENT_HEIGHT - 1, CONTENT_HEIGHT - 8]
      );

      expect(breaks.length).toEqual(1);
      expect(breaks[0].y).toEqual(CONTENT_HEIGHT - 22);
    });

    it("keeps a line above the break line where it is when its middle is above it", () => {
      var doc = createDoc();
      var breaks = doc.context2d.computeTextPageBreaks(
        [CONTENT_HEIGHT - 10, CONTENT_HEIGHT - 30],
        [CONTENT_HEIGHT + 10, CONTENT_HEIGHT - 12]
      );

      expect(breaks.length).toEqual(1);
      expect(breaks[0].y).toEqual(CONTENT_HEIGHT - 10);
    });
    it("accumulates shifts over pages", () => {
      var doc = createDoc();
      var breaks = doc.context2d.computeTextPageBreaks(
        [1610, 800],
        [1640, 830]
      );

      expect(breaks.length).toEqual(2);
      expect(breaks[0].y).toEqual(800);
      expect(breaks[1].y).toEqual(1610);
      // the second boundary is one page below the first break
      expect(breaks[1].shift).toBeCloseTo(
        breaks[0].shift + (800 + CONTENT_HEIGHT - 1610),
        6
      );
    });

    it("starts from the page boundary below posY", () => {
      var doc = createDoc();
      doc.context2d.posY = 2 * CONTENT_HEIGHT + 100;
      var breaks = doc.context2d.computeTextPageBreaks([700], [730]);

      expect(breaks.length).toEqual(1);
      expect(breaks[0].y).toEqual(700);
      expect(breaks[0].shift).toBeCloseTo(CONTENT_HEIGHT - 100 - 700, 6);
    });

    it("returns no breaks and does not hang when margins leave no content height", () => {
      var doc = createDoc();
      doc.context2d.margin = [500, 0, 500, 0];

      expect(doc.context2d.computeTextPageBreaks([100], [113])).toEqual([]);
    });

    it("does not depend on the order of the lines and does not change its input", () => {
      var random = createRandom(7);
      var tops = [];
      var bottoms = [];
      for (var i = 0; i < 400; i++) {
        tops.push(i * 13);
        bottoms.push(i * 13 + 13);
      }
      var expected = createDoc().context2d.computeTextPageBreaks(tops, bottoms);

      var order = tops.map((_, index) => index);
      for (var j = order.length - 1; j > 0; j--) {
        var k = Math.floor(random() * (j + 1));
        var tmp = order[j];
        order[j] = order[k];
        order[k] = tmp;
      }
      var shuffledTops = order.map(index => tops[index]);
      var shuffledBottoms = order.map(index => bottoms[index]);
      var shuffledTopsCopy = shuffledTops.slice();

      var actual = createDoc().context2d.computeTextPageBreaks(
        shuffledTops,
        shuffledBottoms
      );

      expect(expected.length).toBeGreaterThan(3);
      expect(actual).toEqual(expected);
      expect(shuffledTops).toEqual(shuffledTopsCopy);
    });

    it("never leaves a line across a page boundary (randomized layouts)", () => {
      var offsets = [0, 123.456, 2 * CONTENT_HEIGHT + 77.7, 5 * CONTENT_HEIGHT];
      var violations = [];

      for (var seed = 1; seed <= 40; seed++) {
        var random = createRandom(seed);
        var posY = offsets[seed % offsets.length];
        var tops = [];
        var bottoms = [];
        var y = random() * 50;
        var rowCount = 150 + Math.floor(random() * 150);
        for (var row = 0; row < rowCount; row++) {
          // cells of a row with different font sizes, aligned to the top or to the bottom of the row
          var cellCount = 1 + Math.floor(random() * 3);
          var alignBottom = random() < 0.5;
          var cells = [];
          var rowHeight = 0;
          for (var cell = 0; cell < cellCount; cell++) {
            var lineHeight = [9, 13, 13, 17][Math.floor(random() * 4)];
            var lineCount = 1 + Math.floor(random() * 4);
            cells.push({ lineHeight: lineHeight, lineCount: lineCount });
            rowHeight = Math.max(rowHeight, lineHeight * lineCount);
          }
          for (var c = 0; c < cells.length; c++) {
            var blockHeight = cells[c].lineHeight * cells[c].lineCount;
            var blockTop = alignBottom ? y + rowHeight - blockHeight : y;
            for (var line = 0; line < cells[c].lineCount; line++) {
              tops.push(blockTop + line * cells[c].lineHeight);
              bottoms.push(blockTop + (line + 1) * cells[c].lineHeight);
            }
          }
          y += rowHeight + (random() < 0.2 ? 8 : 0);
        }
        var doc = createDoc();
        doc.context2d.posY = posY;
        var breaks = doc.context2d.computeTextPageBreaks(tops, bottoms);

        // texts are placed by their center, see putText()
        var shiftOf = function(middle) {
          var shift = 0;
          for (
            var b = 0;
            b < breaks.length && breaks[b].y <= middle + 0.0001;
            b++
          ) {
            shift = breaks[b].shift;
          }
          return shift;
        };
        var pageOf = function(value) {
          return Math.floor((value + posY) / CONTENT_HEIGHT);
        };

        for (var b = 0; b < breaks.length; b++) {
          var previousShift = b > 0 ? breaks[b - 1].shift : 0;
          if (b > 0 && !(breaks[b].y > breaks[b - 1].y)) {
            violations.push("seed " + seed + ": breaks are not sorted");
          }
          var gap = breaks[b].shift - previousShift;
          if (!(gap > 0 && gap < CONTENT_HEIGHT)) {
            violations.push("seed " + seed + ": invalid gap " + gap);
          }
        }
        for (var i = 0; i < tops.length; i++) {
          var shift = shiftOf((tops[i] + bottoms[i]) / 2);
          if (
            pageOf(tops[i] + shift + 0.0001) !==
            pageOf(bottoms[i] + shift - 0.0001)
          ) {
            violations.push(
              "seed " + seed + ": line " + i + " crosses a page boundary"
            );
            break;
          }
        }
      }

      expect(violations).toEqual([]);
    });

    it("handles tens of thousands of lines in linear time", () => {
      var doc = createDoc();
      var tops = [];
      var bottoms = [];
      for (var i = 0; i < 50000; i++) {
        tops.push(i * 13);
        bottoms.push(i * 13 + 13);
      }

      var start = Date.now();
      var breaks = doc.context2d.computeTextPageBreaks(tops, bottoms);
      var elapsed = Date.now() - start;

      expect(breaks.length).toBeGreaterThan(700);
      // measured: a few milliseconds, the limit only guards against quadratic behavior
      expect(elapsed).toBeLessThan(1000);
    });

    it("is reset by resetContext2D", () => {
      var doc = createDoc();
      doc.context2d.computeTextPageBreaks([800], [830]);
      doc.internal.events.publish("resetContext2D");
      expect(doc.context2d.textPageBreaks).toEqual([]);
    });
  });

  describe("text", () => {
    it("positions texts by layout, not by drawing order", () => {
      var doc = createDoc();
      var ctx = doc.context2d;
      ctx.computeTextPageBreaks([780, 800], [795, 830]);

      // the moved line is drawn first, the line above it afterwards (html2canvas painting order)
      ctx.fillText("Moved", 20, 825);
      ctx.fillText("Stays", 20, 790);

      expect(doc.getNumberOfPages()).toEqual(2);
      expect(getTexts(doc, 1).Stays).toBeCloseTo(MARGIN + 790, 2);
      expect(getTexts(doc, 1).Moved).toBeUndefined();
      // the break line (top 800) starts at the top margin of page 2
      expect(getTexts(doc, 2).Moved).toBeCloseTo(MARGIN + 825 - 800, 2);
      expect(getTexts(doc, 2).Stays).toBeUndefined();
    });

    it("keeps texts of one line together when drawn in separate passes", () => {
      var doc = createDoc();
      var ctx = doc.context2d;
      ctx.computeTextPageBreaks([800, 800, 813], [813, 813, 826]);

      ctx.fillText("plain", 20, 822);
      ctx.fillText("next", 20, 835);
      ctx.fillText("highlighted", 80, 822);

      var texts = getTexts(doc, 2);
      expect(texts.plain).toBeCloseTo(texts.highlighted, 6);
      expect(texts.next - texts.plain).toBeCloseTo(13, 6);
    });

    it("draws texts before the first break where they are", () => {
      var doc = createDoc();
      var ctx = doc.context2d;
      ctx.computeTextPageBreaks([800], [830]);

      ctx.fillText("Top", 20, 100);

      expect(doc.getNumberOfPages()).toEqual(1);
      expect(getTexts(doc, 1).Top).toBeCloseTo(MARGIN + 100, 2);
    });

    it("keeps a marker with its line when its baseline ends up past the break line", () => {
      var doc = createDoc();
      var ctx = doc.context2d;
      // the line [815, 829] crosses the boundary; the marker belongs to the line above it
      var breaks = ctx.computeTextPageBreaks([802, 815], [816, 829]);
      expect(breaks.length).toEqual(1);
      expect(breaks[0].y).toEqual(815);

      // html2canvas draws list markers with 'middle': the baseline is a few points below the given y
      ctx.textBaseline = "middle";
      ctx.fillText("Marker", 20, 811.5);
      ctx.fillText("Next", 20, 840.5);

      expect(getTexts(doc, 1).Marker).toBeGreaterThan(MARGIN + 815);
      expect(getTexts(doc, 1).Next).toBeUndefined();
      expect(getTexts(doc, 2).Next).toBeLessThan(MARGIN + 40);
      expect(getTexts(doc, 2).Marker).toBeUndefined();
    });

    it("does not push a text above the top of the next page", () => {
      var doc = createDoc();
      var ctx = doc.context2d;
      doc.setFontSize(10);
      ctx.computeTextPageBreaks(
        [CONTENT_HEIGHT - 10, CONTENT_HEIGHT - 15],
        [CONTENT_HEIGHT + 10, CONTENT_HEIGHT]
      );

      // glyph box 10 high, its center is below the top of the first line, the glyph itself starts above it
      ctx.fillText("B", 10, CONTENT_HEIGHT - 1);

      expect(getTexts(doc, 1).B).toBeUndefined();
      expect(getTexts(doc, 2).B - 10).toBeGreaterThan(MARGIN - 0.01);
    });

    it("draws a text that is not part of the lines where it is", () => {
      var doc = createDoc();
      var ctx = doc.context2d;
      doc.setFontSize(10);
      // like pseudo element content or an input value: drawn by html2canvas, but not a text node of the element
      ctx.computeTextPageBreaks([100], [113]);

      ctx.fillText("Orphan", 20, CONTENT_HEIGHT + 1);
      ctx.fillText("After", 20, CONTENT_HEIGHT + 30);

      expect(
        pdfContent.parsePage(doc, 1).texts.map(item => item.text.trim())
      ).toEqual(["Orphan"]);
      expect(getTexts(doc, 1).Orphan).toBeCloseTo(
        MARGIN + CONTENT_HEIGHT + 1,
        2
      );
      // texts around it are not moved
      expect(getTexts(doc, 2).After).toBeCloseTo(MARGIN + 30, 2);
      expect(doc.context2d.textPageBreaks).toEqual([]);
    });
    it("draws a line that starts exactly on the boundary at the top of the next page", () => {
      var doc = createDoc();
      var ctx = doc.context2d;
      expect(
        ctx.computeTextPageBreaks([CONTENT_HEIGHT], [CONTENT_HEIGHT + 13])
      ).toEqual([]);

      ctx.fillText("Edge", 20, CONTENT_HEIGHT + 10);

      expect(getTexts(doc, 1).Edge).toBeUndefined();
      expect(getTexts(doc, 2).Edge).toBeCloseTo(MARGIN + 10, 2);
    });

    it("respects posY inside the first page", () => {
      var doc = createDoc();
      var ctx = doc.context2d;
      ctx.posY = 100;
      // the first page boundary is at 721.89 in element coordinates, the second line crosses it
      var breaks = ctx.computeTextPageBreaks([690, 700], [703, 730]);
      expect(breaks.length).toEqual(1);
      expect(breaks[0].y).toEqual(700);

      ctx.fillText("Above", 20, 698);
      ctx.fillText("Moved", 20, 725);

      expect(getTexts(doc, 1).Above).toBeCloseTo(MARGIN + 100 + 698, 2);
      expect(getTexts(doc, 2).Moved).toBeCloseTo(MARGIN + 25, 2);
    });

    it("respects posY on a later page (content that starts below earlier pages)", () => {
      var doc = createDoc();
      var ctx = doc.context2d;
      ctx.posY = 2 * CONTENT_HEIGHT + 77.7;
      // the first page boundary is at 744.19 in element coordinates, the second line crosses it
      var breaks = ctx.computeTextPageBreaks([700, 730], [713, 760]);
      expect(breaks.length).toEqual(1);
      expect(breaks[0].y).toEqual(730);

      ctx.fillText("Above", 20, 711);
      ctx.fillText("Moved", 20, 755);

      expect(doc.getNumberOfPages()).toEqual(4);
      expect(getTexts(doc, 3).Above).toBeCloseTo(MARGIN + 77.7 + 711, 1);
      expect(getTexts(doc, 4).Moved).toBeCloseTo(MARGIN + 25, 1);
    });

    it("does not draw a text that starts beyond the right margin", () => {
      var doc = createDoc();
      var ctx = doc.context2d;
      ctx.computeTextPageBreaks([], []);

      ctx.fillText("Far", 600, 100);
      ctx.fillText("Near", 20, 100);

      expect(getTexts(doc, 1).Far).toBeUndefined();
      expect(getTexts(doc, 1).Near).toBeCloseTo(MARGIN + 100, 2);
    });

    it("calls didDrawPage once for every added page", () => {
      var doc = createDoc();
      var ctx = doc.context2d;
      var calls = 0;
      ctx.didDrawPage = function() {
        calls++;
      };
      ctx.computeTextPageBreaks([], []);

      ctx.fillText("Far down", 20, 2 * CONTENT_HEIGHT + 50);

      expect(doc.getNumberOfPages()).toEqual(3);
      expect(calls).toEqual(2);
    });

    it("adds links at the position of the moved text", () => {
      var doc = createDoc();
      var ctx = doc.context2d;
      ctx.computeTextPageBreaks([800], [830]);
      var links = [];
      ctx.didAddLink = function(page, x, y, w, h, href) {
        links.push({ page: page, x: x, y: y, w: w, h: h, href: href });
      };
      ctx.linkMeta = {
        href: "https://example.com/",
        bounds: { left: 10, top: 800, width: 200, height: 30 }
      };

      ctx.fillText("Link", 30, 825);

      expect(links.length).toEqual(1);
      expect(links[0].page).toEqual(2);
      expect(links[0].href).toEqual("https://example.com/");
      expect(links[0].y + links[0].h).toBeCloseTo(getTexts(doc, 2).Link, 2);
      expect(
        doc.internal.getPageInfo(2).pageContext.annotations.length
      ).toEqual(1);
      expect(
        (doc.internal.getPageInfo(1).pageContext.annotations || []).length
      ).toEqual(0);
    });
  });

  describe("backgrounds, paths and images", () => {
    it("splits a background crossing a break into clipped parts on both pages", () => {
      var doc = createDoc();
      var ctx = doc.context2d;
      ctx.computeTextPageBreaks([800], [830]);

      ctx.fillStyle = "#ff0000";
      ctx.fillRect(20, 780, 100, 40);

      expect(doc.getNumberOfPages()).toEqual(2);
      var first = getShapes(doc, 1);
      var second = getShapes(doc, 2);
      expect(first.length).toEqual(1);
      expect(second.length).toEqual(1);
      // page 1 ends at the break line (800 -> 810 on the page), page 2 starts at the top margin
      expectRange(pdfContent.visibleRange(first[0]), 790, 810);
      expectRange(pdfContent.visibleRange(second[0]), 10, 30);
      pdfContent.expectBalancedGraphicsState(doc);
    });

    it("does not clip a background that doesn't cross a break", () => {
      var doc = createDoc();
      var ctx = doc.context2d;
      ctx.computeTextPageBreaks([800], [830]);

      ctx.fillStyle = "#ff0000";
      ctx.fillRect(20, 805, 100, 20);

      expect(doc.getNumberOfPages()).toEqual(2);
      expect(getShapes(doc, 1).length).toEqual(0);
      var shapes = getShapes(doc, 2);
      expect(shapes.length).toEqual(1);
      expect(shapes[0].clip).toBeNull();
      expect(shapes[0].minY).toBeCloseTo(15, 1);
      expect(shapes[0].maxY).toBeCloseTo(35, 1);
      pdfContent.expectBalancedGraphicsState(doc);
    });

    it("draws a background above the first break where it is", () => {
      var doc = createDoc();
      var ctx = doc.context2d;
      ctx.computeTextPageBreaks([800], [830]);

      ctx.fillRect(20, 100, 100, 20);

      expect(doc.getNumberOfPages()).toEqual(1);
      var shapes = getShapes(doc, 1);
      expect(shapes.length).toEqual(1);
      expect(shapes[0].clip).toBeNull();
      expect(shapes[0].minY).toBeCloseTo(110, 1);
    });

    it("splits an element crossing several breaks into one part per page", () => {
      var doc = createDoc();
      var ctx = doc.context2d;
      var breaks = ctx.computeTextPageBreaks([800, 1610], [830, 1640]);
      expect(breaks.length).toEqual(2);

      ctx.fillRect(20, 780, 100, 870);

      expect(doc.getNumberOfPages()).toEqual(3);
      var visible = [1, 2, 3].map(page => {
        var shapes = getShapes(doc, page);
        expect(shapes.length).toEqual(1);
        return pdfContent.visibleRange(shapes[0]);
      });
      expectRange(visible[0], 790, 810);
      expectRange(visible[1], 10, 820);
      expectRange(visible[2], 10, 50);
      // all parts together are the whole element: 20 + 810 + 40
      expect(
        visible.reduce((sum, range) => sum + range.max - range.min, 0)
      ).toBeCloseTo(870, 1);
      pdfContent.expectBalancedGraphicsState(doc);
    });

    it("puts a line on a break line onto the next page whatever rounding posY brings in", () => {
      var failures = [];
      for (var i = 1; i <= 600; i++) {
        var posY = i * 0.37 + (i % 7) * CONTENT_HEIGHT;
        var doc = createDoc();
        var ctx = doc.context2d;
        ctx.posY = posY;
        var firstPage = Math.floor(posY / CONTENT_HEIGHT) + 1;
        var boundary =
          (Math.floor(posY / CONTENT_HEIGHT) + 1) * CONTENT_HEIGHT - posY;
        var top = boundary - 5;
        var breaks = ctx.computeTextPageBreaks([top], [top + 13]);
        if (breaks.length !== 1 || breaks[0].y !== top) {
          failures.push("posY " + posY + ": no break at " + top);
          continue;
        }

        // a horizontal rule exactly at the top of the moved line (zero height)
        ctx.beginPath();
        ctx.moveTo(20, top);
        ctx.lineTo(120, top);
        ctx.stroke();

        var onFirstPage = getShapes(doc, firstPage, "S").length;
        var onNextPage = getShapes(doc, firstPage + 1, "S").length;
        if (onFirstPage !== 0 || onNextPage !== 1) {
          failures.push(
            "posY " + posY + ": " + onFirstPage + " / " + onNextPage
          );
        }
      }

      expect(failures).toEqual([]);
    });
    it("splits strokes like fills", () => {
      var doc = createDoc();
      var ctx = doc.context2d;
      ctx.computeTextPageBreaks([800], [830]);

      ctx.strokeStyle = "#112233";
      ctx.lineWidth = 2;
      ctx.strokeRect(30, 785, 50, 30);

      expect(doc.getNumberOfPages()).toEqual(2);
      var first = getShapes(doc, 1, "S");
      var second = getShapes(doc, 2, "S");
      expect(first.length).toEqual(1);
      expect(second.length).toEqual(1);
      expect(pdfContent.visibleRange(first[0]).max).toBeCloseTo(810, 1);
      expect(pdfContent.visibleRange(second[0]).min).toBeCloseTo(10, 1);
      pdfContent.expectBalancedGraphicsState(doc);
    });

    it("splits curves crossing a break", () => {
      var doc = createDoc();
      var ctx = doc.context2d;
      ctx.computeTextPageBreaks([800], [830]);

      ctx.fillStyle = "#e9b9bf";
      ctx.beginPath();
      ctx.moveTo(20, 790);
      ctx.bezierCurveTo(60, 770, 100, 810, 140, 830);
      ctx.lineTo(20, 830);
      ctx.closePath();
      ctx.fill();

      expect(doc.getNumberOfPages()).toEqual(2);
      var first = getShapes(doc, 1);
      var second = getShapes(doc, 2);
      expect(first.length).toEqual(1);
      expect(second.length).toEqual(1);
      expect(pdfContent.visibleRange(first[0]).max).toBeCloseTo(810, 1);
      expect(pdfContent.visibleRange(second[0]).min).toBeCloseTo(10, 1);
      pdfContent.expectBalancedGraphicsState(doc);
    });

    it("splits arcs crossing a break and moves arcs below it", () => {
      var doc = createDoc();
      var ctx = doc.context2d;
      ctx.computeTextPageBreaks([800], [830]);

      ctx.fillStyle = "#555555";
      ctx.beginPath();
      ctx.arc(200, 800, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(200, 820, 4, 0, Math.PI * 2);
      ctx.fill();

      expect(doc.getNumberOfPages()).toEqual(2);
      var first = getShapes(doc, 1);
      var second = getShapes(doc, 2);
      expect(first.length).toEqual(1);
      expect(second.length).toEqual(2);
      expectRange(pdfContent.visibleRange(first[0]), 800, 810);
      expectRange(pdfContent.visibleRange(second[0]), 10, 20);
      // the bullet below the break keeps its distance to the break line: 20 pt, minus its radius
      expectRange(pdfContent.visibleRange(second[1]), 26, 34);
      expect(second[1].clip).toBeNull();
      pdfContent.expectBalancedGraphicsState(doc);
    });

    it("splits images crossing a break", () => {
      var doc = createDoc();
      var ctx = doc.context2d;
      ctx.computeTextPageBreaks([800], [830]);

      ctx.drawImage(PNG, 0, 0, 1, 1, 20, 780, 100, 40);

      expect(doc.getNumberOfPages()).toEqual(2);
      var first = pdfContent.parsePage(doc, 1).images;
      var second = pdfContent.parsePage(doc, 2).images;
      expect(first.length).toEqual(1);
      expect(second.length).toEqual(1);
      expectRange(pdfContent.visibleRange(first[0]), 790, 810);
      expectRange(pdfContent.visibleRange(second[0]), 10, 30);
      pdfContent.expectBalancedGraphicsState(doc);
    });

    it("moves an image below a break without clipping it", () => {
      var doc = createDoc();
      var ctx = doc.context2d;
      ctx.computeTextPageBreaks([800], [830]);

      ctx.drawImage(PNG, 0, 0, 1, 1, 20, 805, 100, 20);

      expect(doc.getNumberOfPages()).toEqual(2);
      expect(pdfContent.parsePage(doc, 1).images.length).toEqual(0);
      var images = pdfContent.parsePage(doc, 2).images;
      expect(images.length).toEqual(1);
      expect(images[0].clip).toBeNull();
      expect(images[0].minY).toBeCloseTo(15, 1);
      expect(images[0].maxY).toBeCloseTo(35, 1);
    });

    it("splits at breaks even without page margins", () => {
      var doc = createDoc(0);
      var ctx = doc.context2d;
      ctx.computeTextPageBreaks([830], [850]);

      ctx.fillRect(20, 820, 100, 30);

      expect(doc.getNumberOfPages()).toEqual(2);
      var first = getShapes(doc, 1);
      var second = getShapes(doc, 2);
      expect(first.length).toEqual(1);
      expect(second.length).toEqual(1);
      expectRange(pdfContent.visibleRange(first[0]), 820, 830);
      expectRange(pdfContent.visibleRange(second[0]), 0, 20);
      pdfContent.expectBalancedGraphicsState(doc);
    });

    it("applies a clip path to every part of a split element", () => {
      var doc = createDoc();
      doc.addPage();
      var ctx = doc.context2d;
      ctx.computeTextPageBreaks([800], [830]);

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 780, 200, 50);
      ctx.clip();
      ctx.fillStyle = "#ff0000";
      ctx.fillRect(0, 785, 200, 40);
      ctx.restore();

      var first = pdfContent.parsePage(doc, 1);
      var second = pdfContent.parsePage(doc, 2);
      expect(first.shapes.length).toEqual(1);
      expect(second.shapes.length).toEqual(1);
      // the clip path (drawn by clip() and again for the fill, as before) and the clip of the page part
      expect(first.clips.length).toEqual(3);
      expect(second.clips.length).toEqual(3);
      expectRange(pdfContent.visibleRange(first.shapes[0]), 795, 810);
      expectRange(pdfContent.visibleRange(second.shapes[0]), 10, 35);
      pdfContent.expectBalancedGraphicsState(doc);
    });

    it("keeps q and Q balanced after many split elements", () => {
      var doc = createDoc();
      var ctx = doc.context2d;
      ctx.computeTextPageBreaks([800, 1610], [830, 1640]);

      ctx.save();
      for (var i = 0; i < 50; i++) {
        ctx.save();
        ctx.fillRect(20, 700 + i * 20, 100, 30);
        ctx.restore();
      }
      ctx.restore();

      expect(doc.getNumberOfPages()).toBeGreaterThan(1);
      pdfContent.expectBalancedGraphicsState(doc);
    });
  });

  describe("other autoPaging modes", () => {
    it("ignore stale text page breaks", () => {
      var doc = createDoc();
      var ctx = doc.context2d;
      ctx.computeTextPageBreaks([800], [830]);
      ctx.autoPaging = true;

      ctx.fillRect(20, 810, 100, 40);

      expect(doc.getNumberOfPages()).toEqual(2);
      var first = getShapes(doc, 1);
      var second = getShapes(doc, 2);
      expect(first.length).toEqual(1);
      expect(second.length).toEqual(1);
      // split at the page boundary (PAGE_BOTTOM), not at the stale break, nothing shifted
      expectRange(pdfContent.visibleRange(first[0]), 820, PAGE_BOTTOM);
      expectRange(
        pdfContent.visibleRange(second[0]),
        10,
        10 + 850 - CONTENT_HEIGHT
      );
    });
  });
});
