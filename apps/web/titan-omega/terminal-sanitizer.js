(function (global) {
  "use strict";
  const entityMap = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
  const decodeEscapedText = (value) => String(value).replace(/&amp;|&lt;|&gt;|&quot;|&#39;/g, (token) => entityMap[token]);
  const escapeText = (value) => decodeEscapedText(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
  const safeColor = (value) =>
    /^#[0-9a-f]{3,8}$/i.test(value) ||
    /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/i.test(value) ||
    /^var\(--[a-z0-9_-]+\)$/i.test(value);
  const safeLength = (value) => /^\d+(?:\.\d+)?px$/i.test(value);
  function sanitizeStyle(value) {
    const safe = [];
    for (const declaration of String(value || "").split(";")) {
      const colon = declaration.indexOf(":");
      if (colon < 0) continue;
      const property = declaration.slice(0, colon).trim().toLowerCase();
      const content = declaration.slice(colon + 1).trim();
      if (["color", "background", "background-color"].includes(property) && safeColor(content)) safe.push(property + ":" + content);
      else if (["width", "height", "min-width", "margin-right", "border-radius", "padding"].includes(property) && safeLength(content)) safe.push(property + ":" + content);
      else if (property === "display" && content === "inline-block") safe.push("display:inline-block");
      else if (property === "font-weight" && /^(normal|bold|[1-9]00)$/i.test(content)) safe.push("font-weight:" + content);
      else if (property === "font-style" && /^(normal|italic)$/i.test(content)) safe.push("font-style:" + content);
    }
    return safe.join(";");
  }
  function sanitizeTerminalHtml(input) {
    const tokens = String(input == null ? "" : input).match(/<\/?span\b[^>]*>|[^<]+|</gi) || [];
    let output = "";
    let depth = 0;
    for (const token of tokens) {
      if (/^<\/span\b/i.test(token)) {
        if (depth > 0) { output += "</span>"; depth -= 1; }
        continue;
      }
      if (/^<span\b/i.test(token)) {
        const styleMatch = token.match(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
        const style = sanitizeStyle(styleMatch ? (styleMatch[1] || styleMatch[2] || "") : "");
        output += style ? '<span style="' + style + '">' : "<span>";
        depth += 1;
        continue;
      }
      output += escapeText(token);
    }
    output += "</span>".repeat(depth);
    return output;
  }
  global.TitanTerminalSanitizer = Object.freeze({ sanitizeTerminalHtml });
})(window);
