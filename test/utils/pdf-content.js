/* global jsPDF, expect */
var globalVar =
  (typeof self !== "undefined" && self) ||
  (typeof global !== "undefined" && global) ||
  (typeof window !== "undefined" && window) ||
  Function("return this")();

/**
 * Parses page content streams written by Context2D into drawn items. All y values are "top based" page coordinates
 * (0 is the top edge of the page), as used by html()/Context2D, not PDF coordinates.
 */
globalVar.pdfContent = (function() {
  /**
   * @returns {{
   *   texts: {text: string, x: number, y: number}[],
   *   shapes: {op: string, color: string, minY: number, maxY: number, clip: ?{top: number, bottom: number}}[],
   *   images: {minY: number, maxY: number, clip: ?{top: number, bottom: number}}[],
   *   clips: {top: number, bottom: number}[]
   * }}
   */
  function parsePage(doc, pageNumber) {
    var pageHeight = doc.internal.pageSize.getHeight();
    var lines = doc.internal.pages[pageNumber].join("\n").split("\n");
    var result = { texts: [], shapes: [], images: [], clips: [] };
    var fillColor = null;
    var strokeColor = null;
    var clip = null;
    var clipStack = [];
    var pendingRect = null;
    var points = [];
    var matrix = null;
    var textPosition = null;

    function pushShape(op) {
      var minY;
      var maxY;
      if (points.length > 0) {
        minY = Math.min.apply(null, points);
        maxY = Math.max.apply(null, points);
      } else if (pendingRect) {
        minY = pendingRect.top;
        maxY = pendingRect.bottom;
      }
      if (minY !== undefined) {
        result.shapes.push({
          op: op,
          color: op === "S" ? strokeColor : fillColor,
          minY: minY,
          maxY: maxY,
          clip: clip
        });
      }
      points = [];
      pendingRect = null;
    }

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var parts = line.split(" ");
      var op = parts[parts.length - 1];
      var nums = parts.slice(0, -1).map(parseFloat);
      switch (op) {
        case "q":
          clipStack.push(clip);
          break;
        case "Q":
          clip = clipStack.length > 0 ? clipStack.pop() : null;
          break;
        case "re":
          var yA = pageHeight - nums[1];
          var yB = pageHeight - (nums[1] + nums[3]);
          pendingRect = { top: Math.min(yA, yB), bottom: Math.max(yA, yB) };
          break;
        case "W":
        case "W*":
          clip = pendingRect;
          result.clips.push(pendingRect);
          break;
        case "n":
          points = [];
          pendingRect = null;
          break;
        case "m":
        case "l":
          points.push(pageHeight - nums[1]);
          break;
        case "c":
          points.push(
            pageHeight - nums[1],
            pageHeight - nums[3],
            pageHeight - nums[5]
          );
          break;
        case "f":
        case "f*":
        case "S":
        case "B":
        case "B*":
          pushShape(op);
          break;
        case "rg":
          fillColor = nums.join(" ");
          break;
        case "RG":
          strokeColor = nums.join(" ");
          break;
        case "cm":
          matrix = nums;
          break;
        case "Do":
          result.images.push({
            minY: pageHeight - matrix[5] - matrix[3],
            maxY: pageHeight - matrix[5],
            clip: clip
          });
          break;
        case "Td":
          textPosition = { x: nums[0], y: pageHeight - nums[1] };
          break;
        case "Tj":
          result.texts.push({
            text: line.slice(1, line.lastIndexOf(")")),
            x: textPosition.x,
            y: textPosition.y
          });
          break;
      }
    }
    return result;
  }

  /** part of the item that is not clipped away, null if nothing is visible */
  function visibleRange(item) {
    var min = item.minY;
    var max = item.maxY;
    if (item.clip) {
      min = Math.max(min, item.clip.top);
      max = Math.min(max, item.clip.bottom);
    }
    return max > min ? { min: min, max: max } : null;
  }

  /** the color operands jsPDF writes for the fill color */
  function fillColorOf(hex) {
    var doc = new jsPDF({ unit: "pt", format: "a4", floatPrecision: 2 });
    doc.context2d.fillStyle = hex;
    doc.context2d.fillRect(0, 0, 10, 10);
    return parsePage(doc, 1).shapes[0].color;
  }

  /** every page: q and Q are paired and Q never comes before its q */
  function expectBalancedGraphicsState(doc) {
    for (var page = 1; page <= doc.getNumberOfPages(); page++) {
      var depth = 0;
      var lines = doc.internal.pages[page].join("\n").split("\n");
      for (var i = 0; i < lines.length; i++) {
        if (lines[i] === "q") {
          depth++;
        } else if (lines[i] === "Q") {
          depth--;
          expect(depth).not.toBeLessThan(0);
        }
      }
      expect(depth).toEqual(0);
    }
  }

  return {
    parsePage: parsePage,
    visibleRange: visibleRange,
    fillColorOf: fillColorOf,
    expectBalancedGraphicsState: expectBalancedGraphicsState
  };
})();
