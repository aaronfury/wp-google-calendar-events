<?php
/**
 * Plugin Name:       WP Google Calendar Event List
 * Plugin URI:        https://github.com/aaronfury/wp-google-calendar-events
 * Description:       Display events from Google Calendar or a public ICS file in a customizable Gutenberg block, with the ability to filter the displayed events
 * Version:           0.1.20260823
 * Requires at least: 6.1
 * Requires PHP:      7.4
 * Author:            Aaron Fury
 * Author URI:        https://github.com/aaronfury
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       wp-gcal-events
 * Domain Path:       /languages
 *
 * @package WP_Google_Calendar_Events
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
define( 'WP_GCAL_EVENTS_VERSION',    '0.1.20260614' );
define( 'WP_GCAL_EVENTS_PLUGIN_DIR', plugin_dir_path( __FILE__ ) );
define( 'WP_GCAL_EVENTS_PLUGIN_URL', plugin_dir_url( __FILE__ ) );
define( 'WP_GCAL_EVENTS_BLOCK_NAME', 'wp-gcal-events/wp-google-calendar-events' );

// ---------------------------------------------------------------------------
// Includes
// ---------------------------------------------------------------------------
require_once WP_GCAL_EVENTS_PLUGIN_DIR . 'includes/text-helpers.php';
require_once WP_GCAL_EVENTS_PLUGIN_DIR . 'includes/meeting-helpers.php';
require_once WP_GCAL_EVENTS_PLUGIN_DIR . 'includes/class-ics-parser.php';
require_once WP_GCAL_EVENTS_PLUGIN_DIR . 'includes/class-calendar-fetcher.php';

// ---------------------------------------------------------------------------
// Block Registration
// ---------------------------------------------------------------------------

/**
 * Register the Gutenberg block type using metadata from build/block.json.
 */
function wp_gcal_events_register_block() {
	if ( ! function_exists( 'register_block_type' ) ) {
		return;
	}

	register_block_type(
		WP_GCAL_EVENTS_PLUGIN_DIR . 'build',
		array(
			'render_callback' => 'wp_gcal_events_render_block',
		)
	);
}
add_action( 'init', 'wp_gcal_events_register_block' );

/**
 * Load plugin text domain for i18n.
 */
function wp_gcal_events_load_textdomain() {
	load_plugin_textdomain(
		'wp-gcal-events',
		false,
		dirname( plugin_basename( __FILE__ ) ) . '/languages'
	);
}
add_action( 'init', 'wp_gcal_events_load_textdomain' );

// ---------------------------------------------------------------------------
// Block Render Callback
// ---------------------------------------------------------------------------

/**
 * Server-side render callback for the calendar events block.
 *
 * This function is called both on the frontend (page load) and in the editor
 * (via ServerSideRender REST endpoint). It fetches, filters, and renders events.
 * IMPORTANT: The API Key and Calendar ID are used here server-side only and
 * are never written to the frontend HTML output.
 *
 * @param array  $attributes Block attributes from the editor.
 * @param string $content    Inner block content (unused for dynamic blocks).
 * @return string            Rendered HTML markup.
 */
function wp_gcal_events_render_block( $attributes, $content ) {

	// --- Merge with defaults ---
	$defaults = array(
		'sourceType'      => 'api',
		'icsUrl'          => '',
		'calendarId'      => '',
		'apiKey'          => '',
		'enableFilter'    => false,
		'filterField'     => 'summary',
		'exactMatch'      => false,
		'filterText'      => '',
		'showTime'        => true,
		'showDate'        => true,
		'showTitle'       => true,
		'showDescription' => false,
		'descriptionLimitType'  => 'none',
		'descriptionLimitValue' => 200,
		'showLocation'    => true,
		'showVirtualMeeting' => true,
		'eventsPerPage'   => 10,
		'layoutStyle'     => 'list',
		'showMonthPicker' => true,
		'showPagination'  => true,
		'dateFormat'      => 'F j, Y',
		'futureUnit'      => 'all',
		'futureValue'     => 6,
		'pastUnit'        => 'all',
		'pastValue'       => 1,
	);

	$atts = wp_parse_args( $attributes, $defaults );

	// --- Sanitise all inputs ---
	$source_type     = in_array( $atts['sourceType'], array( 'api', 'ics' ), true ) ? $atts['sourceType'] : 'api';
	$ics_url         = esc_url_raw( $atts['icsUrl'] );
	$calendar_id     = sanitize_text_field( $atts['calendarId'] );
	$api_key         = sanitize_text_field( $atts['apiKey'] );
	$enable_filter   = (bool) $atts['enableFilter'];
	$filter_field    = in_array( $atts['filterField'], array( 'summary', 'description', 'location' ), true )
	                   ? $atts['filterField'] : 'summary';
	$exact_match     = (bool) $atts['exactMatch'];
	$filter_text     = sanitize_text_field( $atts['filterText'] );
	$show_past       = (bool) ($atts['pastUnit'] !== 'none');
	$events_per_page = max( 1, min( 100, absint( $atts['eventsPerPage'] ) ) );
	$layout_style    = in_array( $atts['layoutStyle'], array( 'list', 'compact' ), true ) ? $atts['layoutStyle'] : 'list';
	$date_format     = sanitize_text_field( $atts['dateFormat'] );

	// Optional description length cap (display only — exports keep the full text).
	$desc_limit_type  = in_array( $atts['descriptionLimitType'], array( 'none', 'characters', 'words' ), true )
	                    ? $atts['descriptionLimitType'] : 'none';
	$desc_limit_value = max( 1, min( 5000, absint( $atts['descriptionLimitValue'] ) ) );

	// Past/future display windows ("all" = unbounded on that side).
	$window_units    = array( 'all', 'weeks', 'months', 'years' );
	$future_unit     = in_array( $atts['futureUnit'], $window_units, true ) ? $atts['futureUnit'] : 'all';
	$future_value    = max( 1, min( 120, absint( $atts['futureValue'] ) ) );
	$past_unit       = in_array( $atts['pastUnit'], $window_units, true ) ? $atts['pastUnit'] : 'all';
	$past_value      = max( 1, min( 120, absint( $atts['pastValue'] ) ) );

	/*
	 * Translate the display windows into API time bounds so the fetch returns
	 * the relevant events rather than just the oldest maxResults. Bounds are
	 * day-granular so they don't change on every request (keeps the cache key
	 * stable within a day). ICS windowing is handled by limit_events_by_window().
	 *
	 *   timeMin: start of the past window, or start of today when past events
	 *            are hidden, or unbounded when "all" past events are requested.
	 *   timeMax: end of the future window, or unbounded for "all".
	 */
	$time_min = '';
	$time_max = '';

	if ( $show_past ) {
		if ( 'all' !== $past_unit ) {
			$time_min = gmdate( 'Y-m-d\T00:00:00\Z', strtotime( "-{$past_value} {$past_unit}" ) );
		}
	} else {
		$time_min = gmdate( 'Y-m-d\T00:00:00\Z' );
	}

	if ( 'all' !== $future_unit ) {
		$time_max = gmdate( 'Y-m-d\T23:59:59\Z', strtotime( "+{$future_value} {$future_unit}" ) );
	}

	$display = array(
		'showTime'        => (bool) $atts['showTime'],
		'showDate'        => (bool) $atts['showDate'],
		'showTitle'       => (bool) $atts['showTitle'],
		'showDescription' => (bool) $atts['showDescription'],
		'descriptionLimitType'  => $desc_limit_type,
		'descriptionLimitValue' => $desc_limit_value,
		'showLocation'    => (bool) $atts['showLocation'],
		'showVirtualMeeting' => (bool) $atts['showVirtualMeeting'],
		'showMonthPicker' => (bool) $atts['showMonthPicker'],
		'showPagination'  => (bool) $atts['showPagination'],
		'eventsPerPage'   => $events_per_page,
		'layoutStyle'     => $layout_style,
		'dateFormat'      => $date_format,
	);

	// --- Validate required configuration ---
	if ( 'api' === $source_type && ( empty( $calendar_id ) || empty( $api_key ) ) ) {
		if ( current_user_can( 'edit_posts' ) ) {
			return wp_gcal_events_render_setup_notice(
				__( 'Google Calendar Events: Open the block settings panel and enter your Calendar ID and API Key.', 'wp-gcal-events' )
			);
		}
		return '';
	}

	if ( 'ics' === $source_type && empty( $ics_url ) ) {
		if ( current_user_can( 'edit_posts' ) ) {
			return wp_gcal_events_render_setup_notice(
				__( 'Google Calendar Events: Open the block settings panel and enter your ICS file URL.', 'wp-gcal-events' )
			);
		}
		return '';
	}

	// --- Build a deterministic cache key (does NOT leak the key on output) ---
	$cache_parts = $source_type . '|' . $ics_url . '|' . $calendar_id . '|' . $api_key . '|' . (int) $show_past;
	if ( 'api' === $source_type ) {
		// The API fetch is bounded by the window, so it must vary by the bounds.
		// ICS always downloads the whole file, so its cache is window-independent.
		$cache_parts .= '|' . $time_min . '|' . $time_max;
	}
	$cache_key = 'wp_gcal_events_' . md5( $cache_parts );

	$events = get_transient( $cache_key );

	if ( false === $events ) {
		$fetcher = new WP_GCalEvents_Calendar_Fetcher();

		if ( 'api' === $source_type ) {
			$result = $fetcher->fetch_from_api(
				$calendar_id,
				$api_key,
				array(
					'show_past'   => $show_past,
					'max_results' => 250,
					'time_min'    => $time_min,
					'time_max'    => $time_max,
				)
			);
		} else {
			$result = $fetcher->fetch_from_ics(
				$ics_url,
				array( 'show_past' => $show_past )
			);
		}

		if ( isset( $result['error'] ) ) {
			return wp_gcal_events_render_error( $result['error'] );
		}

		$events = ! empty( $result['events'] ) ? $result['events'] : array();

		/**
		 * Filter the cache duration (in seconds) for fetched events.
		 *
		 * @param int    $duration    Cache duration. Default 900 (15 minutes).
		 * @param string $source_type 'api' or 'ics'.
		 */
		$cache_duration = (int) apply_filters( 'wp_gcal_events_cache_duration', 15 * MINUTE_IN_SECONDS, $source_type );
		set_transient( $cache_key, $events, $cache_duration );
	}

	// --- Apply per-field event filtering ---
	if ( $enable_filter && ! empty( $filter_text ) ) {
		$fetcher = isset( $fetcher ) ? $fetcher : new WP_GCalEvents_Calendar_Fetcher();
		$events  = $fetcher->filter_events( $events, $filter_text, $filter_field, $exact_match );
	}

	// --- Restrict events to the configured past/future window ---
	$fetcher = isset( $fetcher ) ? $fetcher : new WP_GCalEvents_Calendar_Fetcher();
	$events  = $fetcher->limit_events_by_window(
		$events,
		array(
			'future_unit'  => $future_unit,
			'future_value' => $future_value,
			// The past window only applies when past events are being shown;
			// otherwise past events are already excluded at fetch time.
			'past_unit'    => $show_past ? $past_unit : 'all',
			'past_value'   => $past_value,
		)
	);

	// --- Prepare events for output (formatted dates, export URLs) ---
	$prepared_events = array();
	foreach ( $events as $event ) {
		$prepared = wp_gcal_events_prepare_event( $event, $display );
		if ( $prepared ) {
			$prepared_events[] = $prepared;
		}
	}

	// --- Generate a unique ID for this block instance ---
	$block_id = 'wp-gcal-block-' . substr( md5( uniqid( 'wp-gcal', true ) ), 0, 8 );

	return wp_gcal_events_build_block_html( $prepared_events, $display, $block_id );
}

// ---------------------------------------------------------------------------
// Event Preparation
// ---------------------------------------------------------------------------

/**
 * Convert a raw normalised event into an output-ready array.
 *
 * Adds formatted date/time strings, ICS-formatted dates, a sanitised display
 * copy of the description, and generates all three export URLs. Does NOT
 * include the API key or Calendar ID.
 *
 * @param array $event   Normalised event from the fetcher.
 * @param array $display Display settings.
 * @return array|null    Output-ready event array, or null if the event is invalid.
 */
function wp_gcal_events_prepare_event( $event, $display ) {
	if ( empty( $event['start_timestamp'] ) ) {
		return null;
	}

	$start_ts  = (int) $event['start_timestamp'];
	$end_ts    = (int) $event['end_timestamp'];
	$all_day   = ! empty( $event['all_day'] );
	$title     = isset( $event['title'] ) ? (string) $event['title'] : '';
	$desc      = isset( $event['description'] ) ? (string) $event['description'] : '';
	$location  = isset( $event['location'] ) ? (string) $event['location'] : '';
	$date_fmt  = ! empty( $display['dateFormat'] ) ? $display['dateFormat'] : 'F j, Y';

	// Virtual meeting (video conference) details, when the event has one.
	$meeting_url   = isset( $event['meeting_url'] ) ? esc_url_raw( (string) $event['meeting_url'] ) : '';
	$meeting_label = isset( $event['meeting_label'] ) ? sanitize_text_field( (string) $event['meeting_label'] ) : '';

	/*
	 * Export payloads carry the meeting link even when the join details are not
	 * displayed on the page, so an event added to Google/Outlook/Yahoo/.ics is
	 * always joinable. When there is no physical location, the service name
	 * ("Google Meet") is used as the location.
	 */
	$export_desc     = wp_gcal_events_export_description( $desc, $meeting_url, $meeting_label );
	$export_location = wp_gcal_events_export_location( $location, $meeting_url, $meeting_label );

	/*
	 * Display copy of the description: rich text from the calendar is rendered
	 * as HTML (sanitised with wp_kses_post) rather than escaped, and shortened
	 * to the configured word/character budget. The export copy above is always
	 * the full, untrimmed description.
	 */
	$desc_html = wp_gcal_events_description_html(
		$desc,
		$display['descriptionLimitType'] ?? 'none',
		$display['descriptionLimitValue'] ?? 0
	);

	// Formatted display strings (using the site's configured timezone).
	$start_date  = wp_date( $date_fmt, $start_ts );
	$start_time  = $all_day ? '' : wp_date( 'g:i A', $start_ts );
	$end_time    = $all_day ? '' : wp_date( 'g:i A', $end_ts );
	$month_year  = wp_date( 'Y-m', $start_ts ); // Used for the "jump to month" feature.

	// ICS-format dates for export links and client-side ICS generation.
	if ( $all_day ) {
		$start_ics = gmdate( 'Ymd', $start_ts );
		// Google Calendar all-day end is exclusive (next day).
		$end_ics_google = gmdate( 'Ymd', $end_ts );
		$end_ics        = gmdate( 'Ymd', $end_ts );
	} else {
		$start_ics      = gmdate( 'Ymd\THis\Z', $start_ts );
		$end_ics        = gmdate( 'Ymd\THis\Z', $end_ts );
		$end_ics_google = $end_ics;
	}

	return array(
		'id'                => sanitize_text_field( $event['id'] ?? '' ),
		'title'             => $title,
		// Sanitised, length-limited HTML for display.
		'descriptionHtml'   => $desc_html,
		'location'          => $location,
		'meetingUrl'        => $meeting_url,
		'meetingLabel'      => $meeting_label,
		'allDay'            => $all_day,
		'startDate'         => $start_date,
		'startTime'         => $start_time,
		'endTime'           => $end_time,
		'startTs'           => $start_ts,
		'endTs'             => $end_ts,
		'monthYear'         => $month_year,
		'startICS'          => $start_ics,
		'endICS'            => $end_ics,
		// Used by the client-side .ics generator so downloads match the links.
		'exportDescription' => $export_desc,
		'exportLocation'    => $export_location,
		'googleUrl'         => wp_gcal_events_google_calendar_url( $title, $start_ics, $end_ics_google, $export_desc, $export_location, $all_day ),
		'outlookUrl'        => wp_gcal_events_outlook_url( $title, $start_ts, $end_ts, $export_desc, $export_location, $all_day ),
		'yahooUrl'          => wp_gcal_events_yahoo_url( $title, $start_ics, $end_ics, $export_desc, $export_location ),
	);
}

// ---------------------------------------------------------------------------
// Export URL Generators
// ---------------------------------------------------------------------------

/**
 * Build a "Add to Google Calendar" URL.
 *
 * @param string $title       Event title.
 * @param string $start_ics   ICS-formatted start (YYYYMMDDTHHmmssZ or YYYYMMDD).
 * @param string $end_ics     ICS-formatted end.
 * @param string $description Event description.
 * @param string $location    Event location.
 * @param bool   $all_day     Whether the event is all-day.
 * @return string             Full URL.
 */
function wp_gcal_events_google_calendar_url( $title, $start_ics, $end_ics, $description, $location, $all_day = false ) {
	$params = array(
		'action'   => 'TEMPLATE',
		'text'     => $title,
		'dates'    => $start_ics . '/' . $end_ics,
		'details'  => $description,
		'location' => $location,
	);

	return 'https://calendar.google.com/calendar/render?' . http_build_query( $params );
}

/**
 * Build an "Add to Outlook / Live Calendar" URL.
 *
 * @param string $title       Event title.
 * @param int    $start_ts    Start Unix timestamp.
 * @param int    $end_ts      End Unix timestamp.
 * @param string $description Event description.
 * @param string $location    Event location.
 * @param bool   $all_day     Whether the event is all-day.
 * @return string             Full URL.
 */
function wp_gcal_events_outlook_url( $title, $start_ts, $end_ts, $description, $location, $all_day = false ) {
	if ( $all_day ) {
		$start_fmt = gmdate( 'Y-m-d', $start_ts );
		$end_fmt   = gmdate( 'Y-m-d', $end_ts );
	} else {
		$start_fmt = gmdate( 'Y-m-d\TH:i:s\Z', $start_ts );
		$end_fmt   = gmdate( 'Y-m-d\TH:i:s\Z', $end_ts );
	}

	$params = array(
		'rru'      => 'addevent',
		'path'     => '/calendar/action/compose',
		'subject'  => $title,
		'startdt'  => $start_fmt,
		'enddt'    => $end_fmt,
		'body'     => $description,
		'location' => $location,
	);

	if ( $all_day ) {
		$params['allday'] = 'true';
	}

	return 'https://outlook.live.com/calendar/0/deeplink/compose?' . http_build_query( $params );
}

/**
 * Build a "Add to Yahoo Calendar" URL.
 *
 * @param string $title       Event title.
 * @param string $start_ics   ICS-formatted start.
 * @param string $end_ics     ICS-formatted end.
 * @param string $description Event description.
 * @param string $location    Event location.
 * @return string             Full URL.
 */
function wp_gcal_events_yahoo_url( $title, $start_ics, $end_ics, $description, $location ) {
	$params = array(
		'v'      => '60',
		'title'  => $title,
		'st'     => $start_ics,
		'et'     => $end_ics,
		'desc'   => $description,
		'in_loc' => $location,
	);

	return 'https://calendar.yahoo.com/?' . http_build_query( $params );
}

// ---------------------------------------------------------------------------
// HTML Output Builders
// ---------------------------------------------------------------------------

/**
 * Build the complete HTML output for the block.
 *
 * The block is rendered entirely by the frontend JavaScript. PHP only emits:
 *  1. An embedded JSON <script> tag with event data and settings for the
 *     frontend JavaScript. This does NOT contain the API key or Calendar ID.
 *  2. Empty containers for the JavaScript-rendered interactive version
 *     (month selector, paginated list, pagination controls).
 *
 * No event markup is rendered server-side; the interactive container is
 * populated by the frontend script from the embedded JSON payload.
 *
 * @param array  $events   Prepared event array.
 * @param array  $display  Display settings.
 * @param string $block_id Unique block instance identifier.
 * @return string          Full HTML markup.
 */
function wp_gcal_events_build_block_html( $events, $display, $block_id ) {

	if ( empty( $events ) ) {
		return sprintf(
			'<div class="gcal-events-block gcal-events-block--empty" id="%s">'
			. '<p class="gcal-events-no-events">%s</p>'
			. '</div>',
			esc_attr( $block_id ),
			esc_html__( 'No upcoming events found.', 'wp-gcal-events' )
		);
	}

	$layout_class = 'wp-gcal-events-block--' . esc_attr( $display['layoutStyle'] );

	// i18n strings passed to JS (no sensitive data).
	$i18n = array(
		'allMonths'    => __( 'All months', 'wp-gcal-events' ),
		'jumpToMonth'  => __( 'Jump to month:', 'wp-gcal-events' ),
		'prevPage'     => __( '← Previous', 'wp-gcal-events' ),
		'nextPage'     => __( 'Next →', 'wp-gcal-events' ),
		'page'         => __( 'Page', 'wp-gcal-events' ),
		'of'           => __( 'of', 'wp-gcal-events' ),
		'downloadICS'  => __( 'Download .ics', 'wp-gcal-events' ),
		'addToGoogle'  => __( 'Google Calendar', 'wp-gcal-events' ),
		'addToOutlook' => __( 'Outlook', 'wp-gcal-events' ),
		'addToYahoo'   => __( 'Yahoo Calendar', 'wp-gcal-events' ),
		'allDay'       => __( 'All Day', 'wp-gcal-events' ),
		'joinMeeting'  => __( 'Join', 'wp-gcal-events' ),
		'onlineMeeting'=> __( 'Online Meeting', 'wp-gcal-events' ),
		'noEvents'     => __( 'No events found for this period.', 'wp-gcal-events' ),
		'addToCalendar'=> __( 'Add to calendar:', 'wp-gcal-events' ),
	);

	/*
	 * JavaScript data payload.
	 * Contains event data needed only by JS (ICS export, month labels).
	 * NEVER contains the API key or Calendar ID.
	 */
	$js_payload = array(
		'blockId'        => $block_id,
		'eventsPerPage'  => $display['eventsPerPage'],
		'events'         => $events,   // full event data for ICS generation
		'settings'       => $display,  // display toggles for JS-rendered list
		'i18n'           => $i18n,
	);

	ob_start();
	?>
	<div class="wp-gcal-events-block <?php echo esc_attr( $layout_class ); ?>"
		 id="<?php echo esc_attr( $block_id ); ?>"
		 data-block-id="<?php echo esc_attr( $block_id ); ?>"
		 data-events-per-page="<?php echo esc_attr( $display['eventsPerPage'] ); ?>">

		<?php
		/*
		 * Embedded JSON for frontend JavaScript.
		 * JSON_HEX_TAG prevents </script> injection.
		 * JSON_HEX_AMP prevents & from being double-encoded in attributes.
		 */
		?>
		<script type="application/json" class="wp-gcal-events-data">
			<?php echo wp_json_encode( $js_payload, JSON_HEX_TAG | JSON_HEX_AMP ); ?>
		</script>

		<?php // Month navigation — populated by frontend JS. ?>
		<nav class="wp-gcal-events-month-nav" aria-label="<?php esc_attr_e( 'Jump to month', 'wp-gcal-events' ); ?>">
			<div class="wp-gcal-events-month-selector"></div>
		</nav>

		<?php // Interactive (JS-rendered) event list — populated by the frontend script. ?>
		<div class="wp-gcal-events-dynamic-container" aria-live="polite" aria-atomic="true"></div>

		<?php // Pagination controls — populated by frontend JS. ?>
		<nav class="wp-gcal-events-pagination-nav" aria-label="<?php esc_attr_e( 'Events pagination', 'wp-gcal-events' ); ?>">
			<div class="wp-gcal-events-pagination"></div>
		</nav>

	</div>
	<?php
	return ob_get_clean();
}

// ---------------------------------------------------------------------------
// Notice / Error Helpers
// ---------------------------------------------------------------------------

/**
 * Render a setup/configuration notice (shown only to editors).
 *
 * @param string $message Notice text.
 * @return string         HTML notice markup.
 */
function wp_gcal_events_render_setup_notice( $message ) {
	return sprintf(
		'<div class="wp-gcal-events-block wp-gcal-events-block--notice" role="note">'
		. '<p class="wp-gcal-events-notice-message">%s</p>'
		. '</div>',
		esc_html( $message )
	);
}

/**
 * Render an error message (fetch failure, invalid URL, API errors, etc.).
 *
 * @param string $message Error text.
 * @return string         HTML error markup.
 */
function wp_gcal_events_render_error( $message ) {
	return sprintf(
		'<div class="wp-gcal-events-block wp-gcal-events-block--error" role="alert">'
		. '<p class="wp-gcal-events-error-message">%s</p>'
		. '</div>',
		esc_html( $message )
	);
}