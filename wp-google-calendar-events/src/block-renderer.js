/**
 * Google Calendar Events Block — Shared Client-Side Renderer
 *
 * The single source of truth for turning the embedded JSON payload into the
 * interactive event list. Used by BOTH:
 * - frontend.js (the published page view script), and
 * - edit.js (the block editor preview).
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

export class WPGCalEventsBlock {
	/**
	 * @param {HTMLElement} container The .wp-gcal-events-block wrapper element.
	 */
	constructor( container ) {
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
		const dataEl = this.container.querySelector( '.wp-gcal-events-data' );
		if ( ! dataEl ) return;

		try {
			this.data = JSON.parse( dataEl.textContent );
		} catch ( err ) {
			console.error( '[WP-Google-Calendar-Events] Failed to parse JSON payload:', err );
			return;
		}

		this.events = Array.isArray( this.data.events ) ? this.data.events : [];
		this.settings = this.data.settings || {};
		this.i18n = this.data.i18n || {};
		this.eventsPerPage = parseInt( this.container.dataset.eventsPerPage, 10 ) || 10;

		if ( this.events.length === 0 ) return;

		if ( this.settings.showMonthPicker !== false ) {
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
		const idx = this.filtered.findIndex(
			( e ) => Number( e.startTs ) >= nowSec
		);
		if ( idx <= 0 ) return 0;
		return Math.floor( idx / this.eventsPerPage );
	}

	/**
	 * Populate the .gcal-events-month-selector element with a label + <select>.
	 * Only rendered if there are events spanning more than one calendar month.
	 */
	_buildMonthSelector() {
		const months = this._getUniqueMonths();
		if ( months.length < 2 ) return; // Not worth showing if only one month.

		const selector = this.container.querySelector( '.wp-gcal-events-month-selector' );
		if ( ! selector ) return;

		const labelId = `${ this.data.blockId }-month-label`;
		const selectId = `${ this.data.blockId }-month-select`;

		const label = document.createElement( 'label' );
		label.id = labelId;
		label.htmlFor = selectId;
		label.textContent = this.i18n.jumpToMonth || 'Jump to month:';

		const select = document.createElement( 'select' );
		select.id = selectId;
		select.className = 'wp-gcal-events-month-select';
		select.setAttribute( 'aria-labelledby', labelId );

		// "All months" option.
		const allOption = document.createElement( 'option' );
		allOption.value = '';
		allOption.textContent = this.i18n.allMonths || 'All months';
		select.appendChild( allOption );

		// One option per month.
		months.forEach( ( monthYear ) => {
			const option = document.createElement( 'option' );
			option.value = monthYear;
			option.textContent = this._formatMonthYear( monthYear );
			select.appendChild( option );
		} );

		select.addEventListener( 'change', () => {
			this.currentMonth = select.value || null;
			this.currentPage = 0;
			this._applyMonthFilter();
			this._renderPage();
		} );

		selector.appendChild( label );
		selector.appendChild( select );
	}

	/**
	 * Return a sorted, deduplicated list of 'YYYY-MM' strings from events.
	 *
	 * @returns {string[]}
	 */
	_getUniqueMonths() {
		const seen = new Set();
		this.events.forEach( ( e ) => {
			if ( e.monthYear ) seen.add( e.monthYear );
		} );
		return Array.from( seen ).sort();
	}

	/**
	 * Format a 'YYYY-MM' string for display as "Month YYYY".
	 *
	 * @param {string} monthYear e.g. "2026-06"
	 * @returns {string} e.g. "June 2026"
	 */
	_formatMonthYear( monthYear ) {
		const [ year, month ] = monthYear.split( '-' );
		try {
			const date = new Date( parseInt( year, 10 ), parseInt( month, 10 ) - 1, 1 );
			return date.toLocaleDateString( undefined, { month: 'long', year: 'numeric' } );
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
		if ( this.currentMonth ) {
			this.filtered = this.events.filter(
				( e ) => e.monthYear === this.currentMonth
			);
		} else {
			this.filtered = [ ...this.events ];
		}
	}

	/**
	 * Render the current page of events into the dynamic container,
	 * then rebuild the pagination controls.
	 */
	_renderPage() {
		const start = this.currentPage * this.eventsPerPage;
		const end = start + this.eventsPerPage;
		const pageEvents = this.filtered.slice( start, end );

		const dynamicContainer = this.container.querySelector( '.wp-gcal-events-dynamic-container' );
		if ( ! dynamicContainer ) return;

		dynamicContainer.innerHTML = '';

		if ( pageEvents.length === 0 ) {
			const msg = document.createElement( 'p' );
			msg.className = 'wp-gcal-events-no-events';
			msg.textContent = this.i18n.noEvents || 'No events found for this period.';
			dynamicContainer.appendChild( msg );
		} else {
			const ul = this._buildEventList( pageEvents );
			dynamicContainer.appendChild( ul );
		}

		if ( this.settings.showPagination !== false ) {
			this._renderPagination();
		}
	}

	/**
	 * Build a <ul> of event items.
	 *
	 * @param {Object[]} events The page's events.
	 * @returns {HTMLUListElement}
	 */
	_buildEventList( events ) {
		const ul = document.createElement( 'ul' );
		ul.className = 'wp-gcal-events-list';
		ul.setAttribute( 'role', 'list' );

		events.forEach( ( event ) => {
			ul.appendChild( this._buildEventItem( event ) );
		} );

		return ul;
	}

	/**
	 * Build a single <li> event item with all configured fields and action buttons.
	 *
	 * @param {Object} event Prepared event data from the JSON payload.
	 * @returns {HTMLLIElement}
	 */
	_buildEventItem( event ) {
		const s = this.settings; // Display settings shorthand.
		const i18n = this.i18n;
		const li = document.createElement( 'li' );
		li.className = 'wp-gcal-events-item';
		li.setAttribute( 'data-month', event.monthYear || '' );
		li.setAttribute( 'data-index', event.index != null ? event.index : '' );

		// --- Compact layout date badge ---
		if ( 'compact' === s.layoutStyle && s.showDate && event.startTs ) {
			const badge = document.createElement( 'div' );
			badge.className = 'wp-gcal-events-date-badge';
			badge.setAttribute( 'aria-hidden', 'true' );

			const d = new Date( event.startTs * 1000 );

			const mSpan = document.createElement( 'span' );
			mSpan.className = 'wp-gcal-events-date-badge__month';
			mSpan.textContent = d.toLocaleDateString( undefined, { month: 'short' } );

			const dSpan = document.createElement( 'span' );
			dSpan.className = 'wp-gcal-events-date-badge__day';
			dSpan.textContent = d.getDate();

			badge.appendChild( mSpan );
			badge.appendChild( dSpan );

			if ( s.showTime && event.startTime ) {
				const tSpan = document.createElement( 'span' );
				tSpan.className = 'wp-gcal-events-date-badge__time';
				if ( event.allDay ) {
					allDaySpan.textContent = i18n.allDay || 'All Day';
				} else if ( event.startTime ) {
					let timeHtml = this._esc( event.startTime );
					if ( event.endTime && event.endTime !== event.startTime ) {
						timeHtml += `<span class="wp-gcal-events-time-sep" aria-hidden="true"> – </span>${ this._esc( event.endTime ) }`;
					}
					tSpan.innerHTML = timeHtml;
				}
				badge.appendChild( tSpan );
			}

			li.appendChild( badge );
		}

		// --- Item content wrapper ---
		const content = document.createElement( 'div' );
		content.className = 'wp-gcal-events-item-content';

		// --- Header: title + datetime ---
		const header = document.createElement( 'div' );
		header.className = 'wp-gcal-events-item-header';

		if ( s.showTitle && event.title ) {
			const h3 = document.createElement( 'h3' );
			h3.className = 'wp-gcal-events-title';
			h3.textContent = event.title;
			header.appendChild( h3 );
		}

		if ( 'list' === s.layoutStyle && ( s.showDate || s.showTime ) ) {
			const dtRow = document.createElement( 'div' );
			dtRow.className = 'wp-gcal-events-datetime';

			if ( s.showDate && event.startDate ) {
				const dateSpan = document.createElement( 'span' );
				dateSpan.className = 'wp-gcal-events-date';
				dateSpan.innerHTML = this._calendarIcon() + this._esc( event.startDate );
				dtRow.appendChild( dateSpan );
			}

			if ( s.showTime ) {
				if ( event.allDay ) {
					const allDaySpan = document.createElement( 'span' );
					allDaySpan.className = 'wp-gcal-events-time wp-gcal-events-time--all-day';
					allDaySpan.textContent = i18n.allDay || 'All Day';
					dtRow.appendChild( allDaySpan );
				} else if ( event.startTime ) {
					const timeSpan = document.createElement( 'span' );
					timeSpan.className = 'wp-gcal-events-time';
					let timeHtml = this._clockIcon() + this._esc( event.startTime );
					if ( event.endTime && event.endTime !== event.startTime ) {
						timeHtml += `<span class="wp-gcal-events-time-sep" aria-hidden="true"> – </span>${ this._esc( event.endTime ) }`;
					}
					timeSpan.innerHTML = timeHtml;
					dtRow.appendChild( timeSpan );
				}
			}

			header.appendChild( dtRow );
		}

		content.appendChild( header );

		// --- Body: location + virtual meeting + description ---
		const hasLocation = s.showLocation && event.location;
		const hasMeeting = s.showVirtualMeeting !== false && event.meetingUrl;
		const hasDescription = s.showDescription && event.descriptionHtml;

		if ( hasLocation || hasMeeting || hasDescription ) {
			const body = document.createElement( 'div' );
			body.className = 'wp-gcal-events-item-body';

			if ( hasLocation ) {
				const locDiv = document.createElement( 'div' );
				locDiv.className = 'wp-gcal-events-location';
				locDiv.innerHTML = this._pinIcon() + this._esc( event.location );
				body.appendChild( locDiv );
			}

			if ( hasMeeting ) {
				body.appendChild( this._buildMeetingRow( event ) );
			}

			if ( hasDescription ) {
				const descDiv = document.createElement( 'div' );
				descDiv.className = 'wp-gcal-events-description';
				/*
				 * Rendered as markup, not escaped, so calendar descriptions keep
				 * their links and formatting. The payload's descriptionHtml is
				 * sanitised server-side with wp_kses_post() and already trimmed
				 * to the configured word/character limit.
				 */
				descDiv.innerHTML = event.descriptionHtml;
				body.appendChild( descDiv );
			}

			content.appendChild( body );
		}

		// --- Actions ---
		content.appendChild( this._buildActions( event ) );
		li.appendChild( content );
		return li;
	}

	/**
	 * Build the virtual meeting row: a video icon, the service name, and a
	 * link that opens the meeting in a new tab.
	 *
	 * @param {Object} event Prepared event data.
	 * @returns {HTMLDivElement}
	 */
	_buildMeetingRow( event ) {
		const i18n = this.i18n;
		const label = event.meetingLabel || i18n.onlineMeeting || 'Online Meeting';

		const row = document.createElement( 'div' );
		row.className = 'wp-gcal-events-meeting';
		row.innerHTML = this._videoIcon();

		const name = document.createElement( 'span' );
		name.className = 'wp-gcal-events-meeting-label';
		name.textContent = label;
		row.appendChild( name );

		const link = document.createElement( 'a' );
		link.className = 'wp-gcal-events-meeting-link';
		link.href = event.meetingUrl;
		link.target = '_blank';
		link.rel = 'noopener noreferrer';
		link.textContent = i18n.joinMeeting || 'Join';
		link.setAttribute(
			'aria-label',
			`${ i18n.joinMeeting || 'Join' } ${ label }: ${ event.title || '' }`.trim()
		);
		row.appendChild( link );

		return row;
	}

	/**
	 * Build the action buttons row for an event.
	 *
	 * @param {Object} event Prepared event data.
	 * @returns {HTMLDivElement}
	 */
	_buildActions( event ) {
		const i18n = this.i18n;
		const actions = document.createElement( 'div' );
		actions.className = 'wp-gcal-events-item-actions';

		const label = document.createElement( 'span' );
		label.className = 'wp-gcal-events-actions-label';
		label.textContent = i18n.addToCalendar || 'Add to calendar:';
		actions.appendChild( label );

		// Google Calendar link.
		if ( event.googleUrl ) {
			actions.appendChild( this._buildLink(
				event.googleUrl,
				'wp-gcal-events-btn wp-gcal-events-btn--google',
				i18n.addToGoogle || 'Google',
				this._calendarIcon( 13 ),
				`Add "${ event.title }" to Google Calendar (opens in new tab)`
			) );
		}

		// Outlook / Live link.
		if ( event.outlookUrl ) {
			actions.appendChild( this._buildLink(
				event.outlookUrl,
				'wp-gcal-events-btn wp-gcal-events-btn--outlook',
				i18n.addToOutlook || 'Outlook',
				this._calendarIcon( 13 ),
				`Add "${ event.title }" to Outlook Calendar (opens in new tab)`
			) );
		}

		// Yahoo Calendar link.
		if ( event.yahooUrl ) {
			actions.appendChild( this._buildLink(
				event.yahooUrl,
				'wp-gcal-events-btn wp-gcal-events-btn--yahoo',
				i18n.addToYahoo || 'Yahoo',
				this._calendarIcon( 13 ),
				`Add "${ event.title }" to Yahoo Calendar (opens in new tab)`
			) );
		}

		// ICS download button (client-side Blob generation).
		const icsBtn = document.createElement( 'button' );
		icsBtn.type = 'button';
		icsBtn.className = 'wp-gcal-events-btn wp-gcal-events-btn--ics wp-gcal-events-ics-trigger';
		icsBtn.innerHTML = this._downloadIcon( 13 ) + this._esc( i18n.downloadICS || '.ics' );
		icsBtn.setAttribute( 'aria-label', `Download "${ event.title }" as an .ics calendar file` );
		icsBtn.addEventListener( 'click', () => this._downloadICS( event ) );
		actions.appendChild( icsBtn );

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
	_buildLink( href, className, text, iconHtml, ariaLabel ) {
		const a = document.createElement( 'a' );
		a.href = href;
		a.className = className;
		a.target = '_blank';
		a.rel = 'noopener noreferrer';
		a.innerHTML = iconHtml + this._esc( text );
		a.setAttribute( 'aria-label', ariaLabel );
		return a;
	}

	/**
	 * Build or rebuild the pagination controls.
	 */
	_renderPagination() {
		if (this.settings.showPagination === false) return; // Pagination disabled in settings.
		const paginationEl = this.container.querySelector( '.wp-gcal-events-pagination' );
		if ( ! paginationEl ) return;

		paginationEl.innerHTML = '';

		const total = this.filtered.length;
		const totalPages = Math.ceil( total / this.eventsPerPage );

		if ( totalPages < 2 ) return;

		const i18n = this.i18n;

		// Previous button.
		const prevBtn = document.createElement( 'button' );
		prevBtn.type = 'button';
		prevBtn.className = 'wp-gcal-events-pagination-prev';
		prevBtn.textContent = i18n.prevPage || '← Previous';
		prevBtn.disabled = this.currentPage === 0;
		prevBtn.setAttribute( 'aria-label', 'Go to previous page of events' );
		prevBtn.addEventListener( 'click', () => {
			if ( this.currentPage > 0 ) {
				this.currentPage--;
				this._renderPage();
				this._scrollToBlock();
			}
		} );
		paginationEl.appendChild( prevBtn );

		// Page indicator.
		const info = document.createElement( 'span' );
		info.className = 'wp-gcal-events-pagination-info';
		info.textContent = `${ i18n.page || 'Page' } ${ this.currentPage + 1 } ${ i18n.of || 'of' } ${ totalPages }`;
		info.setAttribute( 'aria-live', 'polite' );
		info.setAttribute( 'aria-atomic', 'true' );
		paginationEl.appendChild( info );

		// Next button.
		const nextBtn = document.createElement( 'button' );
		nextBtn.type = 'button';
		nextBtn.className = 'wp-gcal-events-pagination-next';
		nextBtn.textContent = i18n.nextPage || 'Next →';
		nextBtn.disabled = this.currentPage >= totalPages - 1;
		nextBtn.setAttribute( 'aria-label', 'Go to next page of events' );
		nextBtn.addEventListener( 'click', () => {
			if ( this.currentPage < totalPages - 1 ) {
				this.currentPage++;
				this._renderPage();
				this._scrollToBlock();
			}
		} );
		paginationEl.appendChild( nextBtn );
	}

	/**
	 * Smooth-scroll the block into view after a page change.
	 */
	_scrollToBlock() {
		this.container.scrollIntoView( { behavior: 'smooth', block: 'start' } );
	}

	/**
	 * Generate an RFC 5545-compliant ICS file for a single event and trigger
	 * a browser download using a Blob URL.
	 *
	 * @param {Object} event Prepared event data from the JSON payload.
	 */
	_downloadICS( event ) {
		const lines = [
			'BEGIN:VCALENDAR',
			'VERSION:2.0',
			'PRODID:-//WP Google Calendar Events Plugin//EN',
			'CALSCALE:GREGORIAN',
			'METHOD:PUBLISH',
			'BEGIN:VEVENT',
			`UID:${ event.id || ( Date.now() + '@wp-gcal-events-block' ) }`,
			`DTSTAMP:${ this._nowForICS() }`,
			`DTSTART:${ event.startICS || '' }`,
			`DTEND:${ event.endICS || '' }`,
			`SUMMARY:${ this._escapeICSText( event.title || '' ) }`,
		];

		/*
		 * Use the export description/location prepared server-side so the .ics
		 * download carries the same virtual meeting details as the Google,
		 * Outlook, and Yahoo links: the join URL is appended to the body, and
		 * the location falls back to the service name (e.g. "Google Meet")
		 * for events with no physical location. Unlike the displayed copy, the
		 * export description is the full, untrimmed text.
		 */
		const description = event.exportDescription || '';
		const location = event.exportLocation || event.location || '';

		if ( description ) {
			lines.push( `DESCRIPTION:${ this._escapeICSText( description ) }` );
		}
		if ( location ) {
			lines.push( `LOCATION:${ this._escapeICSText( location ) }` );
		}
		if ( event.meetingUrl ) {
			// RFC 7986 CONFERENCE, plus Google's own property for Meet links.
			// Parameter values are quoted, not text-escaped, per RFC 5545 § 3.2.
			const meetingLabel = String(
				event.meetingLabel || 'Online Meeting'
			).replace( /["\\]/g, '' );
			lines.push(
				`CONFERENCE;VALUE=URI;FEATURE=VIDEO;LABEL="${ meetingLabel }":${ event.meetingUrl }`
			);
			lines.push( `X-GOOGLE-CONFERENCE:${ event.meetingUrl }` );
		}

		lines.push( 'END:VEVENT', 'END:VCALENDAR' );

		// RFC 5545 requires CRLF line endings.
		const icsContent = lines.join( '\r\n' );
		const blob = new Blob( [ icsContent ], { type: 'text/calendar;charset=utf-8' } );
		const url = URL.createObjectURL( blob );

		const anchor = document.createElement( 'a' );
		anchor.href = url;
		anchor.download = this._safeFilename( event.title || 'event' ) + '.ics';
		document.body.appendChild( anchor );
		anchor.click();
		document.body.removeChild( anchor );

		// Revoke after a short delay to ensure the download starts.
		setTimeout( () => URL.revokeObjectURL( url ), 2000 );
	}

	/**
	 * Get the current UTC datetime formatted for use as DTSTAMP in ICS.
	 *
	 * @returns {string} e.g. "20241015T142300Z"
	 */
	_nowForICS() {
		const d = new Date();
		return [
			d.getUTCFullYear(),
			String( d.getUTCMonth() + 1 ).padStart( 2, '0' ),
			String( d.getUTCDate() ).padStart( 2, '0' ),
			'T',
			String( d.getUTCHours() ).padStart( 2, '0' ),
			String( d.getUTCMinutes() ).padStart( 2, '0' ),
			String( d.getUTCSeconds() ).padStart( 2, '0' ),
			'Z',
		].join( '' );
	}

	/**
	 * Escape a string for use as an ICS text value per RFC 5545 § 3.3.11.
	 *
	 * @param {string} value
	 * @returns {string}
	 */
	_escapeICSText( value ) {
		return String( value )
			.replace( /\\/g, '\\\\' )
			.replace( /;/g, '\\;' )
			.replace( /,/g, '\\,' )
			.replace( /\r\n/g, '\\n' )
			.replace( /\n/g, '\\n' );
	}

	/**
	 * Convert a string into a safe filename (ASCII, no spaces).
	 *
	 * @param {string} name
	 * @returns {string}
	 */
	_safeFilename( name ) {
		return String( name )
			.normalize( 'NFD' )
			.replace( /[̀-ͯ]/g, '' ) // strip diacritics
			.replace( /[^a-z0-9_\- ]/gi, '' )
			.trim()
			.replace( /\s+/g, '_' )
			.substring( 0, 60 )
			.toLowerCase() || 'event';
	}

	/**
	 * Escape a string for safe HTML text insertion.
	 *
	 * @param {string} text
	 * @returns {string}
	 */
	_esc( text ) {
		const div = document.createElement( 'div' );
		div.appendChild( document.createTextNode( String( text ) ) );
		return div.innerHTML;
	}

	/**
	 * Return an inline calendar SVG icon string.
	 *
	 * @param {number} [size=14]
	 * @returns {string}
	 */
	_calendarIcon( size = 14 ) {
		return `<svg class="wp-gcal-events-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="${ size }" height="${ size }"><path fill="currentColor" d="M19 4h-1V2h-2v2H8V2H6v2H5C3.9 4 3 4.9 3 6v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 16H5V9h14v11zM7 11h5v5H7z"/></svg>`;
	}

	/**
	 * Return an inline clock SVG icon string.
	 *
	 * @param {number} [size=14]
	 * @returns {string}
	 */
	_clockIcon( size = 14 ) {
		return `<svg class="wp-gcal-events-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="${ size }" height="${ size }"><path fill="currentColor" d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67V7z"/></svg>`;
	}

	/**
	 * Return an inline map-pin SVG icon string.
	 *
	 * @param {number} [size=14]
	 * @returns {string}
	 */
	_pinIcon( size = 14 ) {
		return `<svg class="wp-gcal-events-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="${ size }" height="${ size }"><path fill="currentColor" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/></svg>`;
	}

	/**
	 * Return an inline video-camera SVG icon string.
	 *
	 * @param {number} [size=14]
	 * @returns {string}
	 */
	_videoIcon( size = 14 ) {
		return `<svg class="wp-gcal-events-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="${ size }" height="${ size }"><path fill="currentColor" d="M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z"/></svg>`;
	}

	/**
	 * Return an inline download-arrow SVG icon string.
	 *
	 * @param {number} [size=14]
	 * @returns {string}
	 */
	_downloadIcon( size = 14 ) {
		return `<svg class="gcal-events-btn-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="${ size }" height="${ size }"><path fill="currentColor" d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>`;
	}
}

/**
 * Instantiate the renderer for a single block wrapper element.
 *
 * @param {HTMLElement} container A .wp-gcal-events-block element.
 * @returns {WPGCalEventsBlock}
 */
export function renderCalendarBlock( container ) {
	return new WPGCalEventsBlock( container );
}

/**
 * Find and initialise every calendar block in the document (frontend bootstrap).
 */
export function initAllBlocks() {
	document.querySelectorAll( '.wp-gcal-events-block' ).forEach( renderCalendarBlock );
}
