(function (global) {
  "use strict";
  function evaluateArithmetic(input) {
    const source = String(input == null ? "" : input).trim();
    if (!source || source.length > 128) throw new Error("Expression is empty or too long.");
    const compact = source.replace(/\s+/g, "");
    const tokens = compact.match(/\d+(?:\.\d+)?|[()+\-*/%^]/g) || [];
    if (!tokens.length || tokens.length > 64 || tokens.join("") !== compact) throw new Error("Only numbers and arithmetic operators are allowed.");
    let index = 0;
    const bounded = (value) => {
      if (!Number.isFinite(value) || Math.abs(value) > 1e15) throw new Error("Result is outside the supported range.");
      return value;
    };
    function primary() {
      const token = tokens[index++];
      if (token === "(") {
        const value = expression();
        if (tokens[index++] !== ")") throw new Error("Missing closing parenthesis.");
        return value;
      }
      if (!token || !/^\d+(?:\.\d+)?$/.test(token)) throw new Error("Expected a number.");
      return Number(token);
    }
    function power() {
      let value = primary();
      if (tokens[index] === "^") {
        index += 1;
        const exponent = unary();
        if (Math.abs(exponent) > 12) throw new Error("Exponent limit is 12.");
        value = bounded(value ** exponent);
      }
      return value;
    }
    function unary() {
      if (tokens[index] === "+") { index += 1; return unary(); }
      if (tokens[index] === "-") { index += 1; return -unary(); }
      return power();
    }
    function term() {
      let value = unary();
      while (["*", "/", "%"].includes(tokens[index])) {
        const operator = tokens[index++];
        const right = unary();
        if ((operator === "/" || operator === "%") && right === 0) throw new Error("Division by zero.");
        value = bounded(operator === "*" ? value * right : operator === "/" ? value / right : value % right);
      }
      return value;
    }
    function expression() {
      let value = term();
      while (tokens[index] === "+" || tokens[index] === "-") {
        const operator = tokens[index++];
        const right = term();
        value = bounded(operator === "+" ? value + right : value - right);
      }
      return value;
    }
    const result = expression();
    if (index !== tokens.length) throw new Error("Unexpected token.");
    return bounded(result);
  }
  global.TitanSafeArithmetic = Object.freeze({ evaluateArithmetic });
})(window);
