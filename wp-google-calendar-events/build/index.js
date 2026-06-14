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

/***/ "./src/edit.js"
/*!*********************!*\
  !*** ./src/edit.js ***!
  \*********************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (/* binding */ Edit)
/* harmony export */ });
/* harmony import */ var _wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! @wordpress/i18n */ "@wordpress/i18n");
/* harmony import */ var _wordpress_i18n__WEBPACK_IMPORTED_MODULE_0___default = /*#__PURE__*/__webpack_require__.n(_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__);
/* harmony import */ var _wordpress_block_editor__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! @wordpress/block-editor */ "@wordpress/block-editor");
/* harmony import */ var _wordpress_block_editor__WEBPACK_IMPORTED_MODULE_1___default = /*#__PURE__*/__webpack_require__.n(_wordpress_block_editor__WEBPACK_IMPORTED_MODULE_1__);
/* harmony import */ var _wordpress_components__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! @wordpress/components */ "@wordpress/components");
/* harmony import */ var _wordpress_components__WEBPACK_IMPORTED_MODULE_2___default = /*#__PURE__*/__webpack_require__.n(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__);
/* harmony import */ var _wordpress_server_side_render__WEBPACK_IMPORTED_MODULE_3__ = __webpack_require__(/*! @wordpress/server-side-render */ "@wordpress/server-side-render");
/* harmony import */ var _wordpress_server_side_render__WEBPACK_IMPORTED_MODULE_3___default = /*#__PURE__*/__webpack_require__.n(_wordpress_server_side_render__WEBPACK_IMPORTED_MODULE_3__);
/* harmony import */ var _wordpress_element__WEBPACK_IMPORTED_MODULE_4__ = __webpack_require__(/*! @wordpress/element */ "@wordpress/element");
/* harmony import */ var _wordpress_element__WEBPACK_IMPORTED_MODULE_4___default = /*#__PURE__*/__webpack_require__.n(_wordpress_element__WEBPACK_IMPORTED_MODULE_4__);
/* harmony import */ var _wordpress_compose__WEBPACK_IMPORTED_MODULE_5__ = __webpack_require__(/*! @wordpress/compose */ "@wordpress/compose");
/* harmony import */ var _wordpress_compose__WEBPACK_IMPORTED_MODULE_5___default = /*#__PURE__*/__webpack_require__.n(_wordpress_compose__WEBPACK_IMPORTED_MODULE_5__);
/* harmony import */ var _block_renderer__WEBPACK_IMPORTED_MODULE_6__ = __webpack_require__(/*! ./block-renderer */ "./src/block-renderer.js");
/* harmony import */ var react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__ = __webpack_require__(/*! react/jsx-runtime */ "react/jsx-runtime");
/* harmony import */ var react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7___default = /*#__PURE__*/__webpack_require__.n(react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__);
/**
 * Google Calendar Events Block — Editor Component
 *
 * Renders the block inspector controls (sidebar settings panels) and a
 * live server-side preview of the block output via ServerSideRender.
 * A debounce prevents API calls on every keystroke.
 */









const BLOCK_NAME = 'wp-gcal-events/calendar-events';
function Edit({
  attributes,
  setAttributes
}) {
  const blockProps = (0,_wordpress_block_editor__WEBPACK_IMPORTED_MODULE_1__.useBlockProps)({
    className: 'wp-gcal-events-editor-wrapper'
  });
  const {
    sourceType,
    icsUrl,
    calendarId,
    apiKey,
    enableFilter,
    filterField,
    exactMatch,
    filterText,
    showTitle,
    showDate,
    showTime,
    showLocation,
    showDescription,
    eventsPerPage,
    layoutStyle,
    showMonthPicker,
    showPagination,
    dateFormat,
    futureUnit,
    futureValue,
    pastUnit,
    pastValue
  } = attributes;

  /*
   * Debounced attributes for ServerSideRender.
   * The sidebar controls update immediately (good UX), but the preview
   * only re-fetches after 900 ms of no changes to avoid hammering the
   * Google Calendar API on every keystroke.
   */
  const [previewAttributes, setPreviewAttributes] = (0,_wordpress_element__WEBPACK_IMPORTED_MODULE_4__.useState)(attributes);
  const debouncedSetPreview = (0,_wordpress_compose__WEBPACK_IMPORTED_MODULE_5__.useDebounce)(setPreviewAttributes, 900);
  (0,_wordpress_element__WEBPACK_IMPORTED_MODULE_4__.useEffect)(() => {
    debouncedSetPreview({
      ...attributes
    });
  }, [JSON.stringify(attributes)]); // stringify to do value comparison

  /*
   * Client-side preview rendering.
   *
   * ServerSideRender fetches the block markup (the embedded JSON payload plus
   * the empty interactive containers) but does NOT run the view script, so on
   * its own the editor preview would show nothing. We run the SAME renderer
   * the frontend uses against that markup so the editor matches the published
   * page exactly.
   *
   * SSR fetches asynchronously and replaces its container's contents on every
   * attribute change, so we watch the wrapper with a MutationObserver and
   * (re)render whenever a fresh, not-yet-rendered block appears.
   */
  const previewRef = (0,_wordpress_element__WEBPACK_IMPORTED_MODULE_4__.useRef)(null);
  (0,_wordpress_element__WEBPACK_IMPORTED_MODULE_4__.useEffect)(() => {
    const wrapper = previewRef.current;
    if (!wrapper) return;
    const renderPreview = () => {
      const block = wrapper.querySelector('.wp-gcal-events-block');
      // Skip notices/errors/empty states (no data payload) and blocks
      // we've already rendered (guards against our own DOM mutations
      // re-triggering the observer).
      if (!block || block.dataset.gcalRendered) return;
      if (!block.querySelector('.wp-gcal-events-data')) return;
      block.dataset.gcalRendered = '1';
      (0,_block_renderer__WEBPACK_IMPORTED_MODULE_6__.renderCalendarBlock)(block);
    };
    const observer = new MutationObserver(renderPreview);
    observer.observe(wrapper, {
      childList: true,
      subtree: true
    });
    renderPreview(); // In case SSR content is already present.

    return () => observer.disconnect();
  }, []);
  return /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsxs)(_wordpress_element__WEBPACK_IMPORTED_MODULE_4__.Fragment, {
    children: [/*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsxs)(_wordpress_block_editor__WEBPACK_IMPORTED_MODULE_1__.InspectorControls, {
      children: [/*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsxs)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.PanelBody, {
        title: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Calendar Source', 'wp-gcal-events'),
        initialOpen: true,
        children: [/*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.RadioControl, {
          label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Source type', 'wp-gcal-events'),
          selected: sourceType,
          options: [{
            label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Google Calendar API', 'wp-gcal-events'),
            value: 'api'
          }, {
            label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Public ICS File URL', 'wp-gcal-events'),
            value: 'ics'
          }],
          onChange: value => setAttributes({
            sourceType: value
          })
        }), 'ics' === sourceType && /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.TextControl, {
          label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('ICS File URL', 'wp-gcal-events'),
          value: icsUrl,
          onChange: value => setAttributes({
            icsUrl: value
          }),
          placeholder: "https://example.com/calendar.ics",
          help: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Enter the publicly accessible URL of the ICS/iCal file.', 'wp-gcal-events'),
          type: "url"
        }), 'api' === sourceType && /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsxs)(_wordpress_element__WEBPACK_IMPORTED_MODULE_4__.Fragment, {
          children: [/*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.TextControl, {
            label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Calendar ID', 'wp-gcal-events'),
            value: calendarId,
            onChange: value => setAttributes({
              calendarId: value
            }),
            placeholder: "example@group.calendar.google.com",
            help: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Found in Google Calendar → Settings → Integrate calendar.', 'wp-gcal-events')
          }), /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.TextControl, {
            label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('API Key', 'wp-gcal-events'),
            value: apiKey,
            onChange: value => setAttributes({
              apiKey: value
            }),
            type: "password",
            help: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Google Cloud Console API key with Calendar API (Read) access. Stored in post content — use a restricted key.', 'wp-gcal-events')
          }), apiKey && /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.Notice, {
            status: "warning",
            isDismissible: false,
            className: "gcal-events-key-notice",
            children: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Tip: Restrict this API key to the Calendar API and your domain in Google Cloud Console.', 'gcal-events')
          })]
        })]
      }), /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsxs)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.PanelBody, {
        title: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Event Filtering', 'gcal-events'),
        initialOpen: false,
        children: [/*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.ToggleControl, {
          label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Enable event filter', 'gcal-events'),
          checked: enableFilter,
          onChange: value => setAttributes({
            enableFilter: value
          }),
          help: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Show only events whose title (or other field) matches the filter text below.', 'gcal-events')
        }), enableFilter && /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsxs)(_wordpress_element__WEBPACK_IMPORTED_MODULE_4__.Fragment, {
          children: ['api' === sourceType && /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.SelectControl, {
            label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Filter by field', 'gcal-events'),
            value: filterField,
            options: [{
              label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Title / Summary', 'gcal-events'),
              value: 'summary'
            }, {
              label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Description', 'gcal-events'),
              value: 'description'
            }, {
              label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Location', 'gcal-events'),
              value: 'location'
            }],
            onChange: value => setAttributes({
              filterField: value
            })
          }), 'ics' === sourceType && /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)("p", {
            className: "wp-gcal-events-filter-note components-base-control__help",
            children: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('ICS filtering applies to the event title only.', 'wp-gcal-events')
          }), /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.ToggleControl, {
            label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Exact match', 'wp-gcal-events'),
            checked: exactMatch,
            onChange: value => setAttributes({
              exactMatch: value
            }),
            help: exactMatch ? (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Only events with an exact (case-insensitive) match are shown.', 'wp-gcal-events') : (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Events containing the filter text anywhere are shown (substring match).', 'wp-gcal-events')
          }), /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.TextControl, {
            label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Filter text', 'wp-gcal-events'),
            value: filterText,
            onChange: value => setAttributes({
              filterText: value
            }),
            placeholder: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('e.g. Board Meeting', 'wp-gcal-events'),
            help: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Leave blank to show all events.', 'wp-gcal-events')
          })]
        })]
      }), /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsxs)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.PanelBody, {
        title: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Visible Fields', 'wp-gcal-events'),
        initialOpen: false,
        children: [/*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.ToggleControl, {
          label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Show title', 'wp-gcal-events'),
          checked: showTitle,
          onChange: value => setAttributes({
            showTitle: value
          })
        }), /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.ToggleControl, {
          label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Show date', 'wp-gcal-events'),
          checked: showDate,
          onChange: value => setAttributes({
            showDate: value
          })
        }), /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.ToggleControl, {
          label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Show time', 'wp-gcal-events'),
          checked: showTime,
          onChange: value => setAttributes({
            showTime: value
          })
        }), /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.ToggleControl, {
          label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Show location', 'wp-gcal-events'),
          checked: showLocation,
          onChange: value => setAttributes({
            showLocation: value
          })
        }), /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.ToggleControl, {
          label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Show description', 'wp-gcal-events'),
          checked: showDescription,
          onChange: value => setAttributes({
            showDescription: value
          })
        })]
      }), /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsxs)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.PanelBody, {
        title: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Layout & Pagination', 'wp-gcal-events'),
        initialOpen: false,
        children: [/*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.SelectControl, {
          label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Layout style', 'wp-gcal-events'),
          value: layoutStyle,
          options: [{
            label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('List (full width)', 'wp-gcal-events'),
            value: 'list'
          }, {
            label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Compact (date badge)', 'wp-gcal-events'),
            value: 'compact'
          }],
          onChange: value => setAttributes({
            layoutStyle: value
          })
        }), /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.ToggleControl, {
          label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Show month picker', 'wp-gcal-events'),
          checked: showMonthPicker,
          onChange: value => setAttributes({
            showMonthPicker: value
          })
        }), /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.ToggleControl, {
          label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Show pagination', 'wp-gcal-events'),
          checked: showPagination,
          onChange: value => setAttributes({
            showPagination: value
          })
        }), /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.SelectControl, {
          label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Date format', 'wp-gcal-events'),
          value: dateFormat,
          options: [{
            label: 'October 15, 2024',
            value: 'F j, Y'
          }, {
            label: 'Oct 15, 2024',
            value: 'M j, Y'
          }, {
            label: '10/15/2024',
            value: 'm/d/Y'
          }, {
            label: '15/10/2024',
            value: 'd/m/Y'
          }, {
            label: '2024-10-15',
            value: 'Y-m-d'
          }, {
            label: '15 October 2024',
            value: 'j F Y'
          }],
          onChange: value => setAttributes({
            dateFormat: value
          })
        }), /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.RangeControl, {
          label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Events per page', 'wp-gcal-events'),
          value: eventsPerPage,
          onChange: value => setAttributes({
            eventsPerPage: value
          }),
          min: 1,
          max: 50,
          step: 1
        })]
      }), /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsxs)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.PanelBody, {
        title: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Event Date Range', 'wp-gcal-events'),
        initialOpen: false,
        children: [/*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.SelectControl, {
          label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('How far into the future', 'wp-gcal-events'),
          value: futureUnit,
          options: [{
            label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Show only past events', 'wp-gcal-events'),
            value: 'none'
          }, {
            label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('All upcoming events', 'wp-gcal-events'),
            value: 'all'
          }, {
            label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Weeks from now', 'wp-gcal-events'),
            value: 'weeks'
          }, {
            label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Months from now', 'wp-gcal-events'),
            value: 'months'
          }, {
            label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Years from now', 'wp-gcal-events'),
            value: 'years'
          }],
          onChange: value => setAttributes({
            futureUnit: value
          })
        }), !['all', 'none'].includes(futureUnit) && /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.RangeControl, {
          label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Amount', 'wp-gcal-events'),
          value: futureValue,
          onChange: value => setAttributes({
            futureValue: value
          }),
          min: 1,
          max: 60,
          step: 1,
          help: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.sprintf)(/* translators: 1: number, 2: unit (weeks, months, years) */
          (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Showing events up to %1$d %2$s from now.', 'wp-gcal-events'), futureValue, futureUnit)
        }), /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.__experimentalSpacer, {
          marginY: 4
        }), /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.SelectControl, {
          label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('How far into the past', 'wp-gcal-events'),
          value: pastUnit,
          options: [{
            label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Show only upcoming events', 'wp-gcal-events'),
            value: 'none'
          }, {
            label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('All past events', 'wp-gcal-events'),
            value: 'all'
          }, {
            label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Weeks ago', 'wp-gcal-events'),
            value: 'weeks'
          }, {
            label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Months ago', 'wp-gcal-events'),
            value: 'months'
          }, {
            label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Years ago', 'wp-gcal-events'),
            value: 'years'
          }],
          onChange: value => setAttributes({
            pastUnit: value
          })
        }), !['all', 'none'].includes(pastUnit) && /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.RangeControl, {
          label: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Amount', 'wp-gcal-events'),
          value: pastValue,
          onChange: value => setAttributes({
            pastValue: value
          }),
          min: 1,
          max: 60,
          step: 1,
          help: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.sprintf)(/* translators: 1: number, 2: unit (weeks, months, years) */
          (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Showing events from up to %1$d %2$s ago.', 'wp-gcal-events'), pastValue, pastUnit)
        })]
      })]
    }), /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)("div", {
      ...blockProps,
      children: /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)("div", {
        ref: previewRef,
        children: /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)((_wordpress_server_side_render__WEBPACK_IMPORTED_MODULE_3___default()), {
          block: BLOCK_NAME,
          attributes: previewAttributes,
          LoadingResponsePlaceholder: () => /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsxs)("div", {
            className: "wp-gcal-events-ssr-loading",
            children: [/*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)(_wordpress_components__WEBPACK_IMPORTED_MODULE_2__.Spinner, {}), /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)("p", {
              children: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Loading events…', 'wp-gcal-events')
            })]
          }),
          EmptyResponsePlaceholder: () => /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsxs)("div", {
            className: "wp-gcal-events-ssr-empty",
            children: [/*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)("span", {
              className: "dashicons dashicons-calendar-alt",
              "aria-hidden": "true"
            }), /*#__PURE__*/(0,react_jsx_runtime__WEBPACK_IMPORTED_MODULE_7__.jsx)("p", {
              children: (0,_wordpress_i18n__WEBPACK_IMPORTED_MODULE_0__.__)('Configure the block settings in the sidebar to display events.', 'wp-gcal-events')
            })]
          })
        })
      })
    })]
  });
}

/***/ },

/***/ "./src/save.js"
/*!*********************!*\
  !*** ./src/save.js ***!
  \*********************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (/* binding */ Save)
/* harmony export */ });
/**
 * Google Calendar Events Block — Save Component
 *
 * Returns null because this is a dynamic block: all rendering
 * is handled by the PHP render callback (gcal_events_render_block).
 */
function Save() {
  return null;
}

/***/ },

/***/ "./src/editor.scss"
/*!*************************!*\
  !*** ./src/editor.scss ***!
  \*************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
// extracted by mini-css-extract-plugin


/***/ },

/***/ "react/jsx-runtime"
/*!**********************************!*\
  !*** external "ReactJSXRuntime" ***!
  \**********************************/
(module) {

module.exports = window["ReactJSXRuntime"];

/***/ },

/***/ "@wordpress/block-editor"
/*!*************************************!*\
  !*** external ["wp","blockEditor"] ***!
  \*************************************/
(module) {

module.exports = window["wp"]["blockEditor"];

/***/ },

/***/ "@wordpress/blocks"
/*!********************************!*\
  !*** external ["wp","blocks"] ***!
  \********************************/
(module) {

module.exports = window["wp"]["blocks"];

/***/ },

/***/ "@wordpress/components"
/*!************************************!*\
  !*** external ["wp","components"] ***!
  \************************************/
(module) {

module.exports = window["wp"]["components"];

/***/ },

/***/ "@wordpress/compose"
/*!*********************************!*\
  !*** external ["wp","compose"] ***!
  \*********************************/
(module) {

module.exports = window["wp"]["compose"];

/***/ },

/***/ "@wordpress/element"
/*!*********************************!*\
  !*** external ["wp","element"] ***!
  \*********************************/
(module) {

module.exports = window["wp"]["element"];

/***/ },

/***/ "@wordpress/i18n"
/*!******************************!*\
  !*** external ["wp","i18n"] ***!
  \******************************/
(module) {

module.exports = window["wp"]["i18n"];

/***/ },

/***/ "@wordpress/server-side-render"
/*!******************************************!*\
  !*** external ["wp","serverSideRender"] ***!
  \******************************************/
(module) {

module.exports = window["wp"]["serverSideRender"];

/***/ },

/***/ "./src/block.json"
/*!************************!*\
  !*** ./src/block.json ***!
  \************************/
(module) {

module.exports = /*#__PURE__*/JSON.parse('{"$schema":"https://schemas.wp.org/trunk/block.json","apiVersion":3,"name":"wp-gcal-events/calendar-events","version":"1.0.0","title":"WP Google Calendar Events","category":"widgets","icon":"calendar-alt","description":"Display upcoming events from Google Calendar or a public ICS file, with per-event export links for Google Calendar, Outlook, Yahoo Calendar, and ICS download.","keywords":["calendar","events","google calendar","ics","schedule"],"textdomain":"wp-gcal-events","editorScript":"file:./index.js","editorStyle":"file:./index.css","style":"file:./style-frontend.css","viewScript":"file:./frontend.js","attributes":{"sourceType":{"type":"string","default":"api","enum":["api","ics"]},"icsUrl":{"type":"string","default":""},"calendarId":{"type":"string","default":""},"apiKey":{"type":"string","default":""},"enableFilter":{"type":"boolean","default":false},"filterField":{"type":"string","default":"summary","enum":["summary","description","location"]},"exactMatch":{"type":"boolean","default":false},"filterText":{"type":"string","default":""},"showTitle":{"type":"boolean","default":true},"showDate":{"type":"boolean","default":true},"showTime":{"type":"boolean","default":true},"showLocation":{"type":"boolean","default":true},"showDescription":{"type":"boolean","default":false},"eventsPerPage":{"type":"number","default":10},"layoutStyle":{"type":"string","default":"list","enum":["list","compact"]},"showMonthPicker":{"type":"boolean","default":true},"showPagination":{"type":"boolean","default":true},"dateFormat":{"type":"string","default":"F j, Y"},"futureUnit":{"type":"string","default":"all","enum":["none","all","weeks","months","years"]},"futureValue":{"type":"number","default":6},"pastUnit":{"type":"string","default":"all","enum":["none","all","weeks","months","years"]},"pastValue":{"type":"number","default":1}},"supports":{"html":false,"align":["wide","full"],"color":{"background":true,"text":true,"link":true},"spacing":{"padding":true,"margin":["top","bottom"]},"typography":{"fontSize":true,"lineHeight":true}}}');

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
/************************************************************************/
/******/ 	/* webpack/runtime/compat get default export */
/******/ 	(() => {
/******/ 		// getDefaultExport function for compatibility with non-harmony modules
/******/ 		__webpack_require__.n = (module) => {
/******/ 			var getter = module && module.__esModule ?
/******/ 				() => (module['default']) :
/******/ 				() => (module);
/******/ 			__webpack_require__.d(getter, { a: getter });
/******/ 			return getter;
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
/************************************************************************/
var __webpack_exports__ = {};
// This entry needs to be wrapped in an IIFE because it needs to be isolated against other modules in the chunk.
(() => {
/*!**********************!*\
  !*** ./src/index.js ***!
  \**********************/
__webpack_require__.r(__webpack_exports__);
/* harmony import */ var _wordpress_blocks__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! @wordpress/blocks */ "@wordpress/blocks");
/* harmony import */ var _wordpress_blocks__WEBPACK_IMPORTED_MODULE_0___default = /*#__PURE__*/__webpack_require__.n(_wordpress_blocks__WEBPACK_IMPORTED_MODULE_0__);
/* harmony import */ var _edit__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./edit */ "./src/edit.js");
/* harmony import */ var _save__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ./save */ "./src/save.js");
/* harmony import */ var _block_json__WEBPACK_IMPORTED_MODULE_3__ = __webpack_require__(/*! ./block.json */ "./src/block.json");
/* harmony import */ var _editor_scss__WEBPACK_IMPORTED_MODULE_4__ = __webpack_require__(/*! ./editor.scss */ "./src/editor.scss");
/**
 * Google Calendar Events Block — Editor Entry Point
 *
 * Registers the block type and imports editor-specific styles.
 */






// Editor-only styles (loading spinner, placeholder states).

(0,_wordpress_blocks__WEBPACK_IMPORTED_MODULE_0__.registerBlockType)(_block_json__WEBPACK_IMPORTED_MODULE_3__.name, {
  ..._block_json__WEBPACK_IMPORTED_MODULE_3__,
  edit: _edit__WEBPACK_IMPORTED_MODULE_1__["default"],
  save: _save__WEBPACK_IMPORTED_MODULE_2__["default"]
});
})();

/******/ })()
;
//# sourceMappingURL=index.js.map