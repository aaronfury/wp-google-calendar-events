/******/ (() => { // webpackBootstrap
/******/ 	"use strict";
/******/ 	var __webpack_modules__ = ({

/***/ "./src/block-renderer.js"
/*!*******************************!*\
  !*** ./src/block-renderer.js ***!
  \*******************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   WPGCalEventsBlock: () => (/* binding */ WPGCalEventsBlock),
/* harmony export */   initAllBlocks: () => (/* binding */ initAllBlocks),
/* harmony export */   renderCalendarBlock: () => (/* binding */ renderCalendarBlock)
/* harmony export */ });
/**
 * Google Calendar Events Block — Shared Client-Side Renderer
 *
 * The single source of truth for turning the embedded JSON payload into the
 * interactive event list. Used by BOTH:
 *   - frontend.js  (the published page view script), and
 *   - edit.js      (the block editor preview).
 *
 * Keeping the renderer here guarantees the editor preview and the live
 * frontend produce byte-for-byte identical markup.
 *
 * Responsibilities:
 * - Read event + settings data from the embedded JSON <script> tag.
 * - Render a paginated, interactive event list into the dynamic container.
 * - Build a "jump to month" selector above the list.
 * - Build previous/next page controls below the list.
 * - Handle ICS file generation and download entirely client-side.
 *
 * No external dependencies — vanilla ES2017+.
 */

class WPGCalEventsBlock {
  /**
   * @param {HTMLElement} container The .wp-gcal-events-block wrapper element.
   */
  constructor(container) {
    this.container = container;
    this.data = null; // Parsed JSON payload.
    this.events = []; // All events from the payload.
    this.settings = {}; // Display settings.
    this.i18n = {}; // Translated strings.
    this.filtered = []; // Events after month filter.
    this.currentPage = 0;
    this.currentMonth = null; // null = show all months.

    this._init();
  }
  _init() {
    const dataEl = this.container.querySelector('.wp-gcal-events-data');
    if (!dataEl) return;
    try {
      this.data = JSON.parse(dataEl.textContent);
    } catch (err) {
      console.error('[WP-Google-Calendar-Events] Failed to parse JSON payload:', err);
      return;
    }
    this.events = Array.isArray(this.data.events) ? this.data.events : [];
    this.settings = this.data.settings || {};
    this.i18n = this.data.i18n || {};
    this.eventsPerPage = parseInt(this.container.dataset.eventsPerPage, 10) || 10;
    if (this.events.length === 0) return;
    if (this.settings.showMonthPicker !== false) {
      this._buildMonthSelector();
    }
    this._applyMonthFilter();
    // Open on the next upcoming event so past events (when shown) sit on
    // earlier pages and are reached by paging backward.
    this.currentPage = this._defaultPageIndex();
    this._renderPage();
  }

  /**
   * Index of the page that contains the first event starting now or later.
   * Events are sorted ascending by start time, so this is the page of the
   * earliest upcoming event. Returns 0 when every event is upcoming (or none
   * is), which preserves the natural top-of-list view.
   *
   * @returns {number}
   */
  _defaultPageIndex() {
    const nowSec = Date.now() / 1000;
    const idx = this.filtered.findIndex(e => Number(e.startTs) >= nowSec);
    if (idx <= 0) return 0;
    return Math.floor(idx / this.eventsPerPage);
  }

  /**
   * Populate the .gcal-events-month-selector element with a label + <select>.
   * Only rendered if there are events spanning more than one calendar month.
   */
  _buildMonthSelector() {
    const months = this._getUniqueMonths();
    if (months.length < 2) return; // Not worth showing if only one month.

    const selector = this.container.querySelector('.wp-gcal-events-month-selector');
    if (!selector) return;
    const labelId = `${this.data.blockId}-month-label`;
    const selectId = `${this.data.blockId}-month-select`;
    const label = document.createElement('label');
    label.id = labelId;
    label.htmlFor = selectId;
    label.textContent = this.i18n.jumpToMonth || 'Jump to month:';
    const select = document.createElement('select');
    select.id = selectId;
    select.className = 'wp-gcal-events-month-select';
    select.setAttribute('aria-labelledby', labelId);

    // "All months" option.
    const allOption = document.createElement('option');
    allOption.value = '';
    allOption.textContent = this.i18n.allMonths || 'All months';
    select.appendChild(allOption);

    // One option per month.
    months.forEach(monthYear => {
      const option = document.createElement('option');
      option.value = monthYear;
      option.textContent = this._formatMonthYear(monthYear);
      select.appendChild(option);
    });
    select.addEventListener('change', () => {
      this.currentMonth = select.value || null;
      this.currentPage = 0;
      this._applyMonthFilter();
      this._renderPage();
    });
    selector.appendChild(label);
    selector.appendChild(select);
  }

  /**
   * Return a sorted, deduplicated list of 'YYYY-MM' strings from events.
   *
   * @returns {string[]}
   */
  _getUniqueMonths() {
    const seen = new Set();
    this.events.forEach(e => {
      if (e.monthYear) seen.add(e.monthYear);
    });
    return Array.from(seen).sort();
  }

  /**
   * Format a 'YYYY-MM' string for display as "Month YYYY".
   *
   * @param {string} monthYear e.g. "2026-06"
   * @returns {string} e.g. "June 2026"
   */
  _formatMonthYear(monthYear) {
    const [year, month] = monthYear.split('-');
    try {
      const date = new Date(parseInt(year, 10), parseInt(month, 10) - 1, 1);
      return date.toLocaleDateString(undefined, {
        month: 'long',
        year: 'numeric'
      });
    } catch {
      return monthYear;
    }
  }

  // -------------------------------------------------------------------------
  // Filtering & Pagination
  // -------------------------------------------------------------------------

  /**
   * Apply the current month filter, storing results in this.filtered.
   */
  _applyMonthFilter() {
    if (this.currentMonth) {
      this.filtered = this.events.filter(e => e.monthYear === this.currentMonth);
    } else {
      this.filtered = [...this.events];
    }
  }

  /**
   * Render the current page of events into the dynamic container,
   * then rebuild the pagination controls.
   */
  _renderPage() {
    const start = this.currentPage * this.eventsPerPage;
    const end = start + this.eventsPerPage;
    const pageEvents = this.filtered.slice(start, end);
    const dynamicContainer = this.container.querySelector('.wp-gcal-events-dynamic-container');
    if (!dynamicContainer) return;
    dynamicContainer.innerHTML = '';
    if (pageEvents.length === 0) {
      const msg = document.createElement('p');
      msg.className = 'wp-gcal-events-no-events';
      msg.textContent = this.i18n.noEvents || 'No events found for this period.';
      dynamicContainer.appendChild(msg);
    } else {
      const ul = this._buildEventList(pageEvents);
      dynamicContainer.appendChild(ul);
    }
    if (this.settings.showPagination !== false) {
      this._renderPagination();
    }
  }

  /**
   * Build a <ul> of event items.
   *
   * @param {Object[]} events The page's events.
   * @returns {HTMLUListElement}
   */
  _buildEventList(events) {
    const ul = document.createElement('ul');
    ul.className = 'wp-gcal-events-list';
    ul.setAttribute('role', 'list');
    events.forEach(event => {
      ul.appendChild(this._buildEventItem(event));
    });
    return ul;
  }

  /**
   * Build a single <li> event item with all configured fields and action buttons.
   *
   * @param {Object} event Prepared event data from the JSON payload.
   * @returns {HTMLLIElement}
   */
  _buildEventItem(event) {
    const s = this.settings; // Display settings shorthand.
    const i18n = this.i18n;
    const li = document.createElement('li');
    li.className = 'wp-gcal-events-item';
    li.setAttribute('data-month', event.monthYear || '');
    li.setAttribute('data-index', event.index != null ? event.index : '');

    // --- Compact layout date badge ---
    if ('compact' === s.layoutStyle && s.showDate && event.startTs) {
      const badge = document.createElement('div');
      badge.className = 'wp-gcal-events-date-badge';
      badge.setAttribute('aria-hidden', 'true');
      const d = new Date(event.startTs * 1000);
      const mSpan = document.createElement('span');
      mSpan.className = 'wp-gcal-events-date-badge__month';
      mSpan.textContent = d.toLocaleDateString(undefined, {
        month: 'short'
      });
      const dSpan = document.createElement('span');
      dSpan.className = 'wp-gcal-events-date-badge__day';
      dSpan.textContent = d.getDate();
      badge.appendChild(mSpan);
      badge.appendChild(dSpan);
      if (s.showTime && event.startTime) {
        const tSpan = document.createElement('span');
        tSpan.className = 'wp-gcal-events-date-badge__time';
        if (event.allDay) {
          allDaySpan.textContent = i18n.allDay || 'All Day';
        } else if (event.startTime) {
          let timeHtml = this._esc(event.startTime);
          if (event.endTime && event.endTime !== event.startTime) {
            timeHtml += `<span class="wp-gcal-events-time-sep" aria-hidden="true"> – </span>${this._esc(event.endTime)}`;
          }
          tSpan.innerHTML = timeHtml;
        }
        badge.appendChild(tSpan);
      }
      li.appendChild(badge);
    }

    // --- Item content wrapper ---
    const content = document.createElement('div');
    content.className = 'wp-gcal-events-item-content';

    // --- Header: title + datetime ---
    const header = document.createElement('div');
    header.className = 'wp-gcal-events-item-header';
    if (s.showTitle && event.title) {
      const h3 = document.createElement('h3');
      h3.className = 'wp-gcal-events-title';
      h3.textContent = event.title;
      header.appendChild(h3);
    }
    if ('list' === s.layoutStyle && (s.showDate || s.showTime)) {
      const dtRow = document.createElement('div');
      dtRow.className = 'wp-gcal-events-datetime';
      if (s.showDate && event.startDate) {
        const dateSpan = document.createElement('span');
        dateSpan.className = 'wp-gcal-events-date';
        dateSpan.innerHTML = this._calendarIcon() + this._esc(event.startDate);
        dtRow.appendChild(dateSpan);
      }
      if (s.showTime) {
        if (event.allDay) {
          const allDaySpan = document.createElement('span');
          allDaySpan.className = 'wp-gcal-events-time wp-gcal-events-time--all-day';
          allDaySpan.textContent = i18n.allDay || 'All Day';
          dtRow.appendChild(allDaySpan);
        } else if (event.startTime) {
          const timeSpan = document.createElement('span');
          timeSpan.className = 'wp-gcal-events-time';
          let timeHtml = this._clockIcon() + this._esc(event.startTime);
          if (event.endTime && event.endTime !== event.startTime) {
            timeHtml += `<span class="wp-gcal-events-time-sep" aria-hidden="true"> – </span>${this._esc(event.endTime)}`;
          }
          timeSpan.innerHTML = timeHtml;
          dtRow.appendChild(timeSpan);
        }
      }
      header.appendChild(dtRow);
    }
    content.appendChild(header);

    // --- Body: location + description ---
    const hasLocation = s.showLocation && event.location;
    const hasDescription = s.showDescription && event.description;
    if (hasLocation || hasDescription) {
      const body = document.createElement('div');
      body.className = 'wp-gcal-events-item-body';
      if (hasLocation) {
        const locDiv = document.createElement('div');
        locDiv.className = 'wp-gcal-events-location';
        locDiv.innerHTML = this._pinIcon() + this._esc(event.location);
        body.appendChild(locDiv);
      }
      if (hasDescription) {
        const descDiv = document.createElement('div');
        descDiv.className = 'wp-gcal-events-description';
        // Convert newlines to <br> and escape HTML.
        descDiv.innerHTML = this._esc(event.description).replace(/\n/g, '<br>');
        body.appendChild(descDiv);
      }
      content.appendChild(body);
    }

    // --- Actions ---
    content.appendChild(this._buildActions(event));
    li.appendChild(content);
    return li;
  }

  /**
   * Build the action buttons row for an event.
   *
   * @param {Object} event Prepared event data.
   * @returns {HTMLDivElement}
   */
  _buildActions(event) {
    const i18n = this.i18n;
    const actions = document.createElement('div');
    actions.className = 'wp-gcal-events-item-actions';
    const label = document.createElement('span');
    label.className = 'wp-gcal-events-actions-label';
    label.textContent = i18n.addToCalendar || 'Add to calendar:';
    actions.appendChild(label);

    // Google Calendar link.
    if (event.googleUrl) {
      actions.appendChild(this._buildLink(event.googleUrl, 'wp-gcal-events-btn wp-gcal-events-btn--google', i18n.addToGoogle || 'Google', this._calendarIcon(13), `Add "${event.title}" to Google Calendar (opens in new tab)`));
    }

    // Outlook / Live link.
    if (event.outlookUrl) {
      actions.appendChild(this._buildLink(event.outlookUrl, 'wp-gcal-events-btn wp-gcal-events-btn--outlook', i18n.addToOutlook || 'Outlook', this._calendarIcon(13), `Add "${event.title}" to Outlook Calendar (opens in new tab)`));
    }

    // Yahoo Calendar link.
    if (event.yahooUrl) {
      actions.appendChild(this._buildLink(event.yahooUrl, 'wp-gcal-events-btn wp-gcal-events-btn--yahoo', i18n.addToYahoo || 'Yahoo', this._calendarIcon(13), `Add "${event.title}" to Yahoo Calendar (opens in new tab)`));
    }

    // ICS download button (client-side Blob generation).
    const icsBtn = document.createElement('button');
    icsBtn.type = 'button';
    icsBtn.className = 'wp-gcal-events-btn wp-gcal-events-btn--ics wp-gcal-events-ics-trigger';
    icsBtn.innerHTML = this._downloadIcon(13) + this._esc(i18n.downloadICS || '.ics');
    icsBtn.setAttribute('aria-label', `Download "${event.title}" as an .ics calendar file`);
    icsBtn.addEventListener('click', () => this._downloadICS(event));
    actions.appendChild(icsBtn);
    return actions;
  }

  /**
   * Build an <a> link for an external calendar service.
   *
   * @param {string} href The URL.
   * @param {string} className CSS class string.
   * @param {string} text Button label.
   * @param {string} iconHtml SVG icon HTML string.
   * @param {string} ariaLabel Accessible label.
   * @returns {HTMLAnchorElement}
   */
  _buildLink(href, className, text, iconHtml, ariaLabel) {
    const a = document.createElement('a');
    a.href = href;
    a.className = className;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.innerHTML = iconHtml + this._esc(text);
    a.setAttribute('aria-label', ariaLabel);
    return a;
  }

  /**
   * Build or rebuild the pagination controls.
   */
  _renderPagination() {
    if (this.settings.showPagination === false) return; // Pagination disabled in settings.
    const paginationEl = this.container.querySelector('.wp-gcal-events-pagination');
    if (!paginationEl) return;
    paginationEl.innerHTML = '';
    const total = this.filtered.length;
    const totalPages = Math.ceil(total / this.eventsPerPage);
    if (totalPages < 2) return;
    const i18n = this.i18n;

    // Previous button.
    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'wp-gcal-events-pagination-prev';
    prevBtn.textContent = i18n.prevPage || '← Previous';
    prevBtn.disabled = this.currentPage === 0;
    prevBtn.setAttribute('aria-label', 'Go to previous page of events');
    prevBtn.addEventListener('click', () => {
      if (this.currentPage > 0) {
        this.currentPage--;
        this._renderPage();
        this._scrollToBlock();
      }
    });
    paginationEl.appendChild(prevBtn);

    // Page indicator.
    const info = document.createElement('span');
    info.className = 'wp-gcal-events-pagination-info';
    info.textContent = `${i18n.page || 'Page'} ${this.currentPage + 1} ${i18n.of || 'of'} ${totalPages}`;
    info.setAttribute('aria-live', 'polite');
    info.setAttribute('aria-atomic', 'true');
    paginationEl.appendChild(info);

    // Next button.
    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'wp-gcal-events-pagination-next';
    nextBtn.textContent = i18n.nextPage || 'Next →';
    nextBtn.disabled = this.currentPage >= totalPages - 1;
    nextBtn.setAttribute('aria-label', 'Go to next page of events');
    nextBtn.addEventListener('click', () => {
      if (this.currentPage < totalPages - 1) {
        this.currentPage++;
        this._renderPage();
        this._scrollToBlock();
      }
    });
    paginationEl.appendChild(nextBtn);
  }

  /**
   * Smooth-scroll the block into view after a page change.
   */
  _scrollToBlock() {
    this.container.scrollIntoView({
      behavior: 'smooth',
      block: 'start'
    });
  }

  /**
   * Generate an RFC 5545-compliant ICS file for a single event and trigger
   * a browser download using a Blob URL.
   *
   * @param {Object} event Prepared event data from the JSON payload.
   */
  _downloadICS(event) {
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//WP Google Calendar Events Plugin//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT', `UID:${event.id || Date.now() + '@wp-gcal-events-block'}`, `DTSTAMP:${this._nowForICS()}`, `DTSTART:${event.startICS || ''}`, `DTEND:${event.endICS || ''}`, `SUMMARY:${this._escapeICSText(event.title || '')}`];
    if (event.description) {
      lines.push(`DESCRIPTION:${this._escapeICSText(event.description)}`);
    }
    if (event.location) {
      lines.push(`LOCATION:${this._escapeICSText(event.location)}`);
    }
    lines.push('END:VEVENT', 'END:VCALENDAR');

    // RFC 5545 requires CRLF line endings.
    const icsContent = lines.join('\r\n');
    const blob = new Blob([icsContent], {
      type: 'text/calendar;charset=utf-8'
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = this._safeFilename(event.title || 'event') + '.ics';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);

    // Revoke after a short delay to ensure the download starts.
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  /**
   * Get the current UTC datetime formatted for use as DTSTAMP in ICS.
   *
   * @returns {string} e.g. "20241015T142300Z"
   */
  _nowForICS() {
    const d = new Date();
    return [d.getUTCFullYear(), String(d.getUTCMonth() + 1).padStart(2, '0'), String(d.getUTCDate()).padStart(2, '0'), 'T', String(d.getUTCHours()).padStart(2, '0'), String(d.getUTCMinutes()).padStart(2, '0'), String(d.getUTCSeconds()).padStart(2, '0'), 'Z'].join('');
  }

  /**
   * Escape a string for use as an ICS text value per RFC 5545 § 3.3.11.
   *
   * @param {string} value
   * @returns {string}
   */
  _escapeICSText(value) {
    return String(value).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n/g, '\\n').replace(/\n/g, '\\n');
  }

  /**
   * Convert a string into a safe filename (ASCII, no spaces).
   *
   * @param {string} name
   * @returns {string}
   */
  _safeFilename(name) {
    return String(name).normalize('NFD').replace(/[̀-ͯ]/g, '') // strip diacritics
    .replace(/[^a-z0-9_\- ]/gi, '').trim().replace(/\s+/g, '_').substring(0, 60).toLowerCase() || 'event';
  }

  /**
   * Escape a string for safe HTML text insertion.
   *
   * @param {string} text
   * @returns {string}
   */
  _esc(text) {
    const div = document.createElement('div');
    div.appendChild(document.createTextNode(String(text)));
    return div.innerHTML;
  }

  /**
   * Return an inline calendar SVG icon string.
   *
   * @param {number} [size=14]
   * @returns {string}
   */
  _calendarIcon(size = 14) {
    return `<svg class="wp-gcal-events-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="${size}" height="${size}"><path fill="currentColor" d="M19 4h-1V2h-2v2H8V2H6v2H5C3.9 4 3 4.9 3 6v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 16H5V9h14v11zM7 11h5v5H7z"/></svg>`;
  }

  /**
   * Return an inline clock SVG icon string.
   *
   * @param {number} [size=14]
   * @returns {string}
   */
  _clockIcon(size = 14) {
    return `<svg class="wp-gcal-events-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="${size}" height="${size}"><path fill="currentColor" d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67V7z"/></svg>`;
  }

  /**
   * Return an inline map-pin SVG icon string.
   *
   * @param {number} [size=14]
   * @returns {string}
   */
  _pinIcon(size = 14) {
    return `<svg class="wp-gcal-events-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="${size}" height="${size}"><path fill="currentColor" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/></svg>`;
  }

  /**
   * Return an inline download-arrow SVG icon string.
   *
   * @param {number} [size=14]
   * @returns {string}
   */
  _downloadIcon(size = 14) {
    return `<svg class="gcal-events-btn-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="${size}" height="${size}"><path fill="currentColor" d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>`;
  }
}

/**
 * Instantiate the renderer for a single block wrapper element.
 *
 * @param {HTMLElement} container A .wp-gcal-events-block element.
 * @returns {WPGCalEventsBlock}
 */
function renderCalendarBlock(container) {
  return new WPGCalEventsBlock(container);
}

/**
 * Find and initialise every calendar block in the document (frontend bootstrap).
 */
function initAllBlocks() {
  document.querySelectorAll('.wp-gcal-events-block').forEach(renderCalendarBlock);
}

/***/ },

/***/ "./src/frontend.js"
/*!*************************!*\
  !*** ./src/frontend.js ***!
  \*************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony import */ var _style_scss__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./style.scss */ "./src/style.scss");
/* harmony import */ var _block_renderer__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./block-renderer */ "./src/block-renderer.js");
/**
 * Google Calendar Events Block — Frontend View Script
 *
 * Thin bootstrap for the published page. The actual rendering lives in
 * block-renderer.js, which is shared with the editor preview (edit.js) so
 * both contexts produce identical markup.
 *
 * This file's only jobs are to bundle the frontend stylesheet and to
 * initialise every block on the page once the DOM is ready.
 */

// Import the block's main stylesheet so webpack bundles it into style-frontend.css.


if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', _block_renderer__WEBPACK_IMPORTED_MODULE_1__.initAllBlocks);
} else {
  (0,_block_renderer__WEBPACK_IMPORTED_MODULE_1__.initAllBlocks)();
}

/***/ },

/***/ "./src/style.scss"
/*!************************!*\
  !*** ./src/style.scss ***!
  \************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
// extracted by mini-css-extract-plugin


/***/ }

/******/ 	});
/************************************************************************/
/******/ 	// The module cache
/******/ 	var __webpack_module_cache__ = {};
/******/ 	
/******/ 	// The require function
/******/ 	function __webpack_require__(moduleId) {
/******/ 		// Check if module is in cache
/******/ 		var cachedModule = __webpack_module_cache__[moduleId];
/******/ 		if (cachedModule !== undefined) {
/******/ 			return cachedModule.exports;
/******/ 		}
/******/ 		// Create a new module (and put it into the cache)
/******/ 		var module = __webpack_module_cache__[moduleId] = {
/******/ 			// no module.id needed
/******/ 			// no module.loaded needed
/******/ 			exports: {}
/******/ 		};
/******/ 	
/******/ 		// Execute the module function
/******/ 		if (!(moduleId in __webpack_modules__)) {
/******/ 			delete __webpack_module_cache__[moduleId];
/******/ 			var e = new Error("Cannot find module '" + moduleId + "'");
/******/ 			e.code = 'MODULE_NOT_FOUND';
/******/ 			throw e;
/******/ 		}
/******/ 		__webpack_modules__[moduleId](module, module.exports, __webpack_require__);
/******/ 	
/******/ 		// Return the exports of the module
/******/ 		return module.exports;
/******/ 	}
/******/ 	
/******/ 	// expose the modules object (__webpack_modules__)
/******/ 	__webpack_require__.m = __webpack_modules__;
/******/ 	
/************************************************************************/
/******/ 	/* webpack/runtime/chunk loaded */
/******/ 	(() => {
/******/ 		var deferred = [];
/******/ 		__webpack_require__.O = (result, chunkIds, fn, priority) => {
/******/ 			if(chunkIds) {
/******/ 				priority = priority || 0;
/******/ 				for(var i = deferred.length; i > 0 && deferred[i - 1][2] > priority; i--) deferred[i] = deferred[i - 1];
/******/ 				deferred[i] = [chunkIds, fn, priority];
/******/ 				return;
/******/ 			}
/******/ 			var notFulfilled = Infinity;
/******/ 			for (var i = 0; i < deferred.length; i++) {
/******/ 				var [chunkIds, fn, priority] = deferred[i];
/******/ 				var fulfilled = true;
/******/ 				for (var j = 0; j < chunkIds.length; j++) {
/******/ 					if ((priority & 1 === 0 || notFulfilled >= priority) && Object.keys(__webpack_require__.O).every((key) => (__webpack_require__.O[key](chunkIds[j])))) {
/******/ 						chunkIds.splice(j--, 1);
/******/ 					} else {
/******/ 						fulfilled = false;
/******/ 						if(priority < notFulfilled) notFulfilled = priority;
/******/ 					}
/******/ 				}
/******/ 				if(fulfilled) {
/******/ 					deferred.splice(i--, 1)
/******/ 					var r = fn();
/******/ 					if (r !== undefined) result = r;
/******/ 				}
/******/ 			}
/******/ 			return result;
/******/ 		};
/******/ 	})();
/******/ 	
/******/ 	/* webpack/runtime/define property getters */
/******/ 	(() => {
/******/ 		// define getter functions for harmony exports
/******/ 		__webpack_require__.d = (exports, definition) => {
/******/ 			for(var key in definition) {
/******/ 				if(__webpack_require__.o(definition, key) && !__webpack_require__.o(exports, key)) {
/******/ 					Object.defineProperty(exports, key, { enumerable: true, get: definition[key] });
/******/ 				}
/******/ 			}
/******/ 		};
/******/ 	})();
/******/ 	
/******/ 	/* webpack/runtime/hasOwnProperty shorthand */
/******/ 	(() => {
/******/ 		__webpack_require__.o = (obj, prop) => (Object.prototype.hasOwnProperty.call(obj, prop))
/******/ 	})();
/******/ 	
/******/ 	/* webpack/runtime/make namespace object */
/******/ 	(() => {
/******/ 		// define __esModule on exports
/******/ 		__webpack_require__.r = (exports) => {
/******/ 			if(typeof Symbol !== 'undefined' && Symbol.toStringTag) {
/******/ 				Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });
/******/ 			}
/******/ 			Object.defineProperty(exports, '__esModule', { value: true });
/******/ 		};
/******/ 	})();
/******/ 	
/******/ 	/* webpack/runtime/jsonp chunk loading */
/******/ 	(() => {
/******/ 		// no baseURI
/******/ 		
/******/ 		// object to store loaded and loading chunks
/******/ 		// undefined = chunk not loaded, null = chunk preloaded/prefetched
/******/ 		// [resolve, reject, Promise] = chunk loading, 0 = chunk loaded
/******/ 		var installedChunks = {
/******/ 			"frontend": 0,
/******/ 			"./style-frontend": 0
/******/ 		};
/******/ 		
/******/ 		// no chunk on demand loading
/******/ 		
/******/ 		// no prefetching
/******/ 		
/******/ 		// no preloaded
/******/ 		
/******/ 		// no HMR
/******/ 		
/******/ 		// no HMR manifest
/******/ 		
/******/ 		__webpack_require__.O.j = (chunkId) => (installedChunks[chunkId] === 0);
/******/ 		
/******/ 		// install a JSONP callback for chunk loading
/******/ 		var webpackJsonpCallback = (parentChunkLoadingFunction, data) => {
/******/ 			var [chunkIds, moreModules, runtime] = data;
/******/ 			// add "moreModules" to the modules object,
/******/ 			// then flag all "chunkIds" as loaded and fire callback
/******/ 			var moduleId, chunkId, i = 0;
/******/ 			if(chunkIds.some((id) => (installedChunks[id] !== 0))) {
/******/ 				for(moduleId in moreModules) {
/******/ 					if(__webpack_require__.o(moreModules, moduleId)) {
/******/ 						__webpack_require__.m[moduleId] = moreModules[moduleId];
/******/ 					}
/******/ 				}
/******/ 				if(runtime) var result = runtime(__webpack_require__);
/******/ 			}
/******/ 			if(parentChunkLoadingFunction) parentChunkLoadingFunction(data);
/******/ 			for(;i < chunkIds.length; i++) {
/******/ 				chunkId = chunkIds[i];
/******/ 				if(__webpack_require__.o(installedChunks, chunkId) && installedChunks[chunkId]) {
/******/ 					installedChunks[chunkId][0]();
/******/ 				}
/******/ 				installedChunks[chunkId] = 0;
/******/ 			}
/******/ 			return __webpack_require__.O(result);
/******/ 		}
/******/ 		
/******/ 		var chunkLoadingGlobal = globalThis["webpackChunkwp_google_calendar_events"] = globalThis["webpackChunkwp_google_calendar_events"] || [];
/******/ 		chunkLoadingGlobal.forEach(webpackJsonpCallback.bind(null, 0));
/******/ 		chunkLoadingGlobal.push = webpackJsonpCallback.bind(null, chunkLoadingGlobal.push.bind(chunkLoadingGlobal));
/******/ 	})();
/******/ 	
/************************************************************************/
/******/ 	
/******/ 	// startup
/******/ 	// Load entry module and return exports
/******/ 	// This entry module depends on other loaded chunks and execution need to be delayed
/******/ 	var __webpack_exports__ = __webpack_require__.O(undefined, ["./style-frontend"], () => (__webpack_require__("./src/frontend.js")))
/******/ 	__webpack_exports__ = __webpack_require__.O(__webpack_exports__);
/******/ 	
/******/ })()
;
//# sourceMappingURL=frontend.js.map