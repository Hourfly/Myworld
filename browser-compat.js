/* MyWorld cross-browser compatibility layer.
   Keep this file dependency-free and safe to execute before the main app. */
(function (window) {
  'use strict';
  var proto;
  if (!String.prototype.replaceAll) {
    Object.defineProperty(String.prototype, 'replaceAll', {
      configurable: true, writable: true,
      value: function (search, replacement) {
        if (search instanceof RegExp && !search.global) throw new TypeError('replaceAll requires a global RegExp');
        return this.replace(search instanceof RegExp ? search : new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), replacement);
      }
    });
  }
  if (!Object.fromEntries) {
    Object.fromEntries = function (entries) {
      var result = {}, list = Array.from(entries);
      for (var i = 0; i < list.length; i++) result[list[i][0]] = list[i][1];
      return result;
    };
  }
  if (!Array.prototype.at) {
    Object.defineProperty(Array.prototype, 'at', { configurable: true, writable: true, value: function (index) {
      var i = Number(index) || 0; if (i < 0) i += this.length;
      return i < 0 || i >= this.length ? undefined : this[i];
    }});
  }
  if (window.Element && !Element.prototype.replaceChildren) {
    Element.prototype.replaceChildren = function () {
      while (this.firstChild) this.removeChild(this.firstChild);
      for (var i = 0; i < arguments.length; i++) {
        var node = arguments[i] && arguments[i].nodeType ? arguments[i] : document.createTextNode(String(arguments[i]));
        this.appendChild(node);
      }
    };
  }
  if (window.NodeList && !NodeList.prototype.forEach) {
    NodeList.prototype.forEach = Array.prototype.forEach;
  }
  if (window.crypto && !window.crypto.randomUUID && window.crypto.getRandomValues) {
    try {
      Object.defineProperty(window.crypto, 'randomUUID', { configurable: true, value: function () {
        var bytes = new Uint8Array(16); window.crypto.getRandomValues(bytes);
        bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
        var hex = Array.prototype.map.call(bytes, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
        return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
      }});
    } catch (_) {}
  }
})(window);
