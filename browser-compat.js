/* MyWorld cross-browser compatibility helpers. No browser or country is blocked here. */
(function (window) {
  'use strict';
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
      var result = {};
      var list = Array.from(entries); for (var i = 0; i < list.length; i++) result[list[i][0]] = list[i][1];
      return result;
    };
  }
  if (window.crypto && !window.crypto.randomUUID && window.crypto.getRandomValues) {
    window.crypto.randomUUID = function () {
      var bytes = new Uint8Array(16);
      window.crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 15) | 64;
      bytes[8] = (bytes[8] & 63) | 128;
      var hex = Array.prototype.map.call(bytes, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
    };
  }
})(window);
