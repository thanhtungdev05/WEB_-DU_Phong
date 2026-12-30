/**
 * devices/ax3000gzv3/utils.js — Shared lesson registration & LuCI modal snapshot helpers for ONT AX3000GZV3
 */
(function () {
  'use strict';

  function rejectSave(doc) {
    if (doc) {
      doc._ftcSaveRejected = true;
      doc._ftcIsSaved = false;
      doc._ftcLastModalSnapshotStamp = 0;
    }
    if (typeof window !== 'undefined') {
      window._hasClickedSaveInGuide = false;
    }
    return false;
  }

  function readRuleElementValue(modal, el) {
    if (!el) return '';
    var tag = (el.tagName || '').toLowerCase();
    var type = (el.type || '').toLowerCase();
    if (tag === 'input' && type === 'checkbox') {
      return el.checked ? '1' : '0';
    }
    if (tag === 'input' && type === 'radio') {
      if (el.checked) return el.value !== undefined ? String(el.value) : '1';
      if (el.name && modal) {
        var radios = modal.querySelectorAll('input[type="radio"]');
        for (var i = 0; i < radios.length; i++) {
          if (radios[i].name === el.name && radios[i].checked) {
            return radios[i].value !== undefined ? String(radios[i].value) : '1';
          }
        }
      }
      return '';
    }
    if (el.value !== undefined && el.value !== null) {
      return String(el.value);
    }
    return String(el.textContent || '');
  }

  function evaluateRuleMatch(rule, actualVal) {
    var val = rule.trim ? String(actualVal).trim() : String(actualVal);
    if (rule.type === 'any_of' && Array.isArray(rule.expected)) {
      for (var i = 0; i < rule.expected.length; i++) {
        var cand = rule.trim ? String(rule.expected[i]).trim() : String(rule.expected[i]);
        if (val === cand) return true;
      }
      return false;
    }
    var expected = rule.trim ? String(rule.expected || '').trim() : String(rule.expected || '');
    return val === expected;
  }

  /**
   * Validate an open LuCI 25.x modal on Apply click and snapshot rule evaluation
   * into _sessionRuleCache before LuCI closes or reloads the page.
   */
  function snapshotModalLessonSave(simWin, lessonObj, options) {
    var doc = simWin && simWin.document;
    if (!doc || !lessonObj || !lessonObj.grading || !Array.isArray(lessonObj.grading.rules)) {
      return false;
    }
    var modal = doc.querySelector('body.modal-overlay-active .cbi-modal');
    if (!modal) {
      var snapScope = 'ax3000gzv3:' + lessonObj.id;
      var saveStamp = doc._ftcLastSaveInteraction || 0;
      if (doc._ftcIsSaved === true && !doc._ftcSaveRejected &&
          saveStamp && doc._ftcLastModalSnapshotStamp === saveStamp &&
          window._sessionRuleCacheScope === snapScope && window._sessionRuleCache) {
        return true;
      }
      return rejectSave(doc);
    }
    if (modal.querySelector('input.cbi-input-invalid, select.cbi-input-invalid, textarea.cbi-input-invalid')) {
      return rejectSave(doc);
    }
    if (options && typeof options.validate === 'function' && options.validate(modal, doc) === false) {
      return rejectSave(doc);
    }

    var scope = 'ax3000gzv3:' + lessonObj.id;
    window._sessionRuleCacheScope = scope;
    window._sessionRuleCache = window._sessionRuleCache || {};

    lessonObj.grading.rules.forEach(function (rule) {
      var el = doc.querySelector(rule.selector);
      var rawVal = readRuleElementValue(modal, el);
      var val = rule.trim ? rawVal.trim() : rawVal;
      var entry = {
        actualValue: val,
        isSaved: true,
        isMatch: Boolean(el) && evaluateRuleMatch(rule, val)
      };
      window._sessionRuleCache[rule.id] = entry;
      if (typeof _trackingSession !== 'undefined' && _trackingSession && _trackingSession.ruleCache) {
        _trackingSession.ruleCache[rule.id] = entry;
      }
    });

    doc._ftcLastModalSnapshotStamp = doc._ftcLastSaveInteraction || Date.now();
    return true;
  }

  function registerLesson(lessonObj) {
    window.DEVICE_AX3000GZV3_LESSONS = window.DEVICE_AX3000GZV3_LESSONS || [];
    var list = window.DEVICE_AX3000GZV3_LESSONS;
    var idx = list.findIndex(function (l) { return l && l.id === lessonObj.id; });
    if (idx >= 0) {
      list[idx] = lessonObj;
    } else {
      list.push(lessonObj);
    }
  }

  window.AX3000GZV3_UTILS = {
    registerLesson: registerLesson,
    snapshotModalLessonSave: snapshotModalLessonSave,
    rejectSave: rejectSave
  };
})();
