<?php
/**
 * Plugin Name:       WP Google Calendar Event List
 * Plugin URI:        https://github.com/aaronfury/wp-google-calendar-events
 * Description:       Display events from Google Calendar or a public ICS file in a customizable Gutenberg block, with the ability to filter the displayed events
 * Version:           1.0.0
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
define( 'WP_GCAL_EVENTS_VERSION',    '1.0.0' );
define( 'WP_GCAL_EVENTS_PLUGIN_DIR', plugin_dir_path( __FILE__ ) );
define( 'WP_GCAL_EVENTS_PLUGIN_URL', plugin_dir_url( __FILE__ ) );
define( 'WP_GCAL_EVENTS_BLOCK_NAME', 'wp-gcal-events/wp-google-calendar-events' );

// ---------------------------------------------------------------------------
// Includes
// ---------------------------------------------------------------------------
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
		'showLocation'    => true,
		'eventsPerPage'   => 10,
		'showPastEvents'  => false,
		'layoutStyle'     => 'list',
		'dateFormat'      => 'F j, Y',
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
	$show_past       = (bool) $atts['showPastEvents'];
	$events_per_page = max( 1, min( 100, absint( $atts['eventsPerPage'] ) ) );
	$layout_style    = in_array( $atts['layoutStyle'], array( 'list', 'compact' ), true ) ? $atts['layoutStyle'] : 'list';
	$date_format     = sanitize_text_field( $atts['dateFormat'] );

	$display = array(
		'showTime'        => (bool) $atts['showTime'],
		'showDate'        => (bool) $atts['showDate'],
		'showTitle'       => (bool) $atts['showTitle'],
		'showDescription' => (bool) $atts['showDescription'],
		'showLocation'    => (bool) $atts['showLocation'],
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
	$cache_key = 'wp_gcal_events_' . md5(
		$source_type . '|' . $ics_url . '|' . $calendar_id . '|' . $api_key . '|' . (int) $show_past
	);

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
 * Adds formatted date/time strings, ICS-formatted dates, and generates all
 * three export URLs. Does NOT include the API key or Calendar ID.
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
		'id'          => sanitize_text_field( $event['id'] ?? '' ),
		'title'       => $title,
		'description' => $desc,
		'location'    => $location,
		'allDay'      => $all_day,
		'startDate'   => $start_date,
		'startTime'   => $start_time,
		'endTime'     => $end_time,
		'startTs'     => $start_ts,
		'endTs'       => $end_ts,
		'monthYear'   => $month_year,
		'startICS'    => $start_ics,
		'endICS'      => $end_ics,
		'googleUrl'   => wp_gcal_events_google_calendar_url( $title, $start_ics, $end_ics_google, $desc, $location, $all_day ),
		'outlookUrl'  => wp_gcal_events_outlook_url( $title, $start_ts, $end_ts, $desc, $location, $all_day ),
		'yahooUrl'    => wp_gcal_events_yahoo_url( $title, $start_ics, $end_ics, $desc, $location ),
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
 * The output consists of:
 *  1. An embedded JSON <script> tag with event data and settings for the
 *     frontend JavaScript. This does NOT contain the API key or Calendar ID.
 *  2. A static HTML list rendered by PHP (SEO-friendly, no-JS fallback).
 *  3. Empty containers for the JavaScript-enhanced interactive version
 *     (month selector, paginated list, pagination controls).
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
		<script type="application/json" class="gcal-events-data">
			<?php echo wp_json_encode( $js_payload, JSON_HEX_TAG | JSON_HEX_AMP ); ?>
		</script>

		<?php // Month navigation — populated by frontend JS. ?>
		<nav class="wp-gcal-events-month-nav" aria-label="<?php esc_attr_e( 'Jump to month', 'wp-gcal-events' ); ?>">
			<div class="wp-gcal-events-month-selector"></div>
		</nav>

		<?php
		/*
		 * Static (PHP-rendered) event list.
		 * Visible by default; the frontend JS will hide this div and render
		 * an interactive paginated version in .gcal-events-dynamic-container.
		 * If JavaScript is unavailable, this remains as the fully-visible fallback.
		 */
		?>
		<div class="wp-gcal-events-static-container">
			<?php echo wp_gcal_events_render_static_list( $events, $display ); ?>
		</div>

		<?php // Dynamic (JS-rendered) container — hidden until JS takes over. ?>
		<div class="wp-gcal-events-dynamic-container" style="display:none;" aria-live="polite" aria-atomic="true"></div>

		<?php // Pagination controls — populated by frontend JS. ?>
		<nav class="wp-gcal-events-pagination-nav" aria-label="<?php esc_attr_e( 'Events pagination', 'wp-gcal-events' ); ?>">
			<div class="wp-gcal-events-pagination"></div>
		</nav>

	</div>
	<?php
	return ob_get_clean();
}

/**
 * Render the complete static (no-JS) event list as a <ul>.
 *
 * @param array $events  Prepared events.
 * @param array $display Display settings.
 * @return string        HTML <ul> list.
 */
function wp_gcal_events_render_static_list( $events, $display ) {
	if ( empty( $events ) ) {
		return '<p class="wp-gcal-events-no-events">' . esc_html__( 'No upcoming events.', 'wp-gcal-events' ) . '</p>';
	}

	$html = '<ul class="wp-gcal-events-list" role="list">';
	foreach ( $events as $index => $event ) {
		$html .= wp_gcal_events_render_event_item( $event, $display, $index );
	}
	$html .= '</ul>';

	return $html;
}

/**
 * Render a single event <li> item with all visible fields and export actions.
 *
 * @param array $event   Prepared event data.
 * @param array $display Display settings.
 * @param int   $index   Zero-based event index (used by JS for ICS lookup).
 * @return string        HTML <li> markup.
 */
function wp_gcal_events_render_event_item( $event, $display, $index = 0 ) {
	// Extract values with safe defaults.
	$title       = $event['title']      ?? '';
	$description = $event['description'] ?? '';
	$location    = $event['location']   ?? '';
	$start_date  = $event['startDate']  ?? '';
	$start_time  = $event['startTime']  ?? '';
	$end_time    = $event['endTime']    ?? '';
	$all_day     = ! empty( $event['allDay'] );
	$month_year  = $event['monthYear']  ?? '';
	$google_url  = $event['googleUrl']  ?? '';
	$outlook_url = $event['outlookUrl'] ?? '';
	$yahoo_url   = $event['yahooUrl']   ?? '';
	$start_ts    = $event['startTs']    ?? 0;

	ob_start();
	?>
	<li class="wp-gcal-events-item"
		data-month="<?php echo esc_attr( $month_year ); ?>"
		data-index="<?php echo esc_attr( $index ); ?>">

		<?php if ( 'compact' === $display['layoutStyle'] && $display['showDate'] && $start_ts ) : ?>
		<div class="wp-gcal-events-date-badge" aria-hidden="true">
			<span class="wp-gcal-events-date-badge__month"><?php echo esc_html( wp_date( 'M', $start_ts ) ); ?></span>
			<span class="wp-gcal-events-date-badge__day"><?php echo esc_html( wp_date( 'j', $start_ts ) ); ?></span>
		</div>
		<?php endif; ?>

		<div class="wp-gcal-events-item-content">

			<div class="wp-gcal-events-item-header">

				<?php if ( $display['showTitle'] && '' !== $title ) : ?>
				<h3 class="wp-gcal-events-title"><?php echo esc_html( $title ); ?></h3>
				<?php endif; ?>

				<?php if ( $display['showDate'] || $display['showTime'] ) : ?>
				<div class="wp-gcal-events-datetime">

					<?php if ( $display['showDate'] && '' !== $start_date ) : ?>
					<span class="wp-gcal-events-date">
						<?php
						// Inline SVG calendar icon (decorative).
						echo '<svg class="wp-gcal-events-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M19 4h-1V2h-2v2H8V2H6v2H5C3.9 4 3 4.9 3 6v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 16H5V9h14v11zM7 11h5v5H7z"/></svg>';
						echo esc_html( $start_date );
						?>
					</span>
					<?php endif; ?>

					<?php if ( $display['showTime'] ) : ?>
						<?php if ( $all_day ) : ?>
						<span class="wp-gcal-events-time wp-gcal-events-time--all-day">
							<?php esc_html_e( 'All Day', 'gcal-events' ); ?>
						</span>
						<?php elseif ( '' !== $start_time ) : ?>
						<span class="wp-gcal-events-time">
							<?php
							echo '<svg class="wp-gcal-events-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67V7z"/></svg>';
							echo esc_html( $start_time );
							if ( '' !== $end_time && $end_time !== $start_time ) {
								echo '<span class="wp-gcal-events-time-sep" aria-hidden="true"> – </span>';
								echo esc_html( $end_time );
							}
							?>
						</span>
						<?php endif; ?>
					<?php endif; ?>

				</div>
				<?php endif; ?>

			</div><!-- .wp-gcal-events-item-header -->

			<?php if ( ( $display['showLocation'] && '' !== $location ) || ( $display['showDescription'] && '' !== $description ) ) : ?>
			<div class="wp-gcal-events-item-body">

				<?php if ( $display['showLocation'] && '' !== $location ) : ?>
				<div class="wp-gcal-events-location">
					<?php
					echo '<svg class="wp-gcal-events-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/></svg>';
					echo esc_html( $location );
					?>
				</div>
				<?php endif; ?>

				<?php if ( $display['showDescription'] && '' !== $description ) : ?>
				<div class="wp-gcal-events-description">
					<?php
					// Allow only safe inline elements; newlines become <br>.
					echo wp_kses(
						nl2br( esc_html( $description ) ),
						array( 'br' => array() )
					);
					?>
				</div>
				<?php endif; ?>

			</div><!-- .wp-gcal-events-item-body -->
			<?php endif; ?>

			<?php // Export / RSVP action buttons. ?>
			<div class="wp-gcal-events-item-actions">

				<span class="wp-gcal-events-actions-label"><?php esc_html_e( 'Add to calendar:', 'gcal-events' ); ?></span>

				<?php if ( ! empty( $google_url ) ) : ?>
				<a href="<?php echo esc_url( $google_url ); ?>"
				   class="wp-gcal-events-btn wp-gcal-events-btn--google"
				   target="_blank"
				   rel="noopener noreferrer"
				   aria-label="<?php echo esc_attr( sprintf(
				   	/* translators: %s: event title */
				   	__( 'Add "%s" to Google Calendar (opens in new tab)', 'gcal-events' ),
				   	$title
				   ) ); ?>">
					<svg class="wp-gcal-events-btn-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="13" height="13">
						<path fill="currentColor" d="M19 4h-1V2h-2v2H8V2H6v2H5C3.9 4 3 4.9 3 6v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 16H5V9h14v11z"/>
					</svg>
					<?php esc_html_e( 'Google', 'gcal-events' ); ?>
				</a>
				<?php endif; ?>

				<?php if ( ! empty( $outlook_url ) ) : ?>
				<a href="<?php echo esc_url( $outlook_url ); ?>"
				   class="wp-gcal-events-btn wp-gcal-events-btn--outlook"
				   target="_blank"
				   rel="noopener noreferrer"
				   aria-label="<?php echo esc_attr( sprintf(
				   	/* translators: %s: event title */
				   	__( 'Add "%s" to Outlook Calendar (opens in new tab)', 'gcal-events' ),
				   	$title
				   ) ); ?>">
					<svg class="wp-gcal-events-btn-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="13" height="13">
						<path fill="currentColor" d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/>
					</svg>
					<?php esc_html_e( 'Outlook', 'gcal-events' ); ?>
				</a>
				<?php endif; ?>

				<?php if ( ! empty( $yahoo_url ) ) : ?>
				<a href="<?php echo esc_url( $yahoo_url ); ?>"
				   class="wp-gcal-events-btn wp-gcal-events-btn--yahoo"
				   target="_blank"
				   rel="noopener noreferrer"
				   aria-label="<?php echo esc_attr( sprintf(
				   	/* translators: %s: event title */
				   	__( 'Add "%s" to Yahoo Calendar (opens in new tab)', 'gcal-events' ),
				   	$title
				   ) ); ?>">
					<svg class="wp-gcal-events-btn-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="13" height="13">
						<path fill="currentColor" d="M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 14H4V8l8 5 8-5v10zm-8-7L4 6h16l-8 5z"/>
					</svg>
					<?php esc_html_e( 'Yahoo', 'gcal-events' ); ?>
				</a>
				<?php endif; ?>

				<?php
				/*
				 * ICS download button.
				 * The data-event-index attribute lets the frontend JS look up
				 * the full event data from the embedded JSON for ICS generation.
				 * This button requires JavaScript; without it, the other export
				 * links (Google, Outlook, Yahoo) provide alternative options.
				 */
				?>
				<button type="button"
				        class="wp-gcal-events-btn wp-gcal-events-btn--ics wp-gcal-events-ics-trigger"
				        data-event-index="<?php echo esc_attr( $index ); ?>"
				        aria-label="<?php echo esc_attr( sprintf(
				        	/* translators: %s: event title */
				        	__( 'Download "%s" as an .ics calendar file', 'gcal-events' ),
				        	$title
				        ) ); ?>">
					<svg class="wp-gcal-events-btn-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="13" height="13">
						<path fill="currentColor" d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/>
					</svg>
					<?php esc_html_e( '.ics', 'gcal-events' ); ?>
				</button>

			</div><!-- .wp-gcal-events-item-actions -->

		</div><!-- .wp-gcal-events-item-content -->

	</li>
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