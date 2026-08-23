<?php
/**
 * Calendar Data Fetcher
 *
 * Retrieves events from the Google Calendar Events API or from a public ICS
 * file URL, normalises them into a common array structure, and provides
 * per-field filtering.
 *
 * Normalised event array keys:
 * id - string - Unique event identifier.
 * title - string - Event title / summary.
 * description - string - Event description body.
 * location - string - Event location.
 * meeting_url - string - Virtual meeting (video conference) join URL, or ''.
 * meeting_label - string - Meeting service name, e.g. "Google Meet", or ''.
 * all_day - bool - True for all-day (DATE) events.
 * start_timestamp - int - Unix timestamp of the event start.
 * end_timestamp - int - Unix timestamp of the event end.
 *
 * @package WP_Google_Calendar_Events
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class WP_GCalEvents_Calendar_Fetcher {

	// ---------------------------------------------------------------------------
	// Public API
	// ---------------------------------------------------------------------------

	/**
	 * Fetch events from the Google Calendar Events list endpoint.
	 *
	 * Uses the v3 REST API with an API key (no OAuth required for public calendars).
	 * Endpoint: GET /calendar/v3/calendars/{calendarId}/events
	 *
	 * @param string $calendar_id Google Calendar ID.
	 * @param string $api_key Google Cloud API key with Calendar API access.
	 * @param array $args {
	 * Optional arguments.
	 * @type bool $show_past Include past events. Default false.
	 * @type int $max_results Max events to fetch (1–2500). Default 250.
	 * @type string $time_min RFC3339 lower bound (timeMin). Default: start
	 * of today when $show_past is false, else none.
	 * @type string $time_max RFC3339 upper bound (timeMax). Default none.
	 * }
	 * @return array {
	 * Result array.
	 * @type array $events Normalised event array. Present on success.
	 * @type string $error Error message. Present on failure.
	 * }
	 */
	public function fetch_from_api( $calendar_id, $api_key, array $args = array() ) {
		if ( empty( $calendar_id ) || empty( $api_key ) ) {
			return array( 'error' => __( 'Calendar ID and API Key are required.', 'gcal-events' ) );
		}

		$show_past = ! empty( $args['show_past'] );
		$max_results = isset( $args['max_results'] ) ? max( 1, min( 2500, (int) $args['max_results'] ) ) : 250;
		$time_min = isset( $args['time_min'] ) ? (string) $args['time_min'] : '';
		$time_max = isset( $args['time_max'] ) ? (string) $args['time_max'] : '';

		$query_params = array(
			'key' => $api_key,
			'singleEvents' => 'true', // Expand recurring events into individual instances.
			'orderBy' => 'startTime',
			'maxResults' => $max_results,
		);

		if ( '' !== $time_min ) {
			$query_params['timeMin'] = $time_min;
		} elseif ( ! $show_past ) {
			// Default lower bound: the start of today (UTC).
			$query_params['timeMin'] = gmdate( 'Y-m-d\T00:00:00\Z' );
		}

		if ( '' !== $time_max ) {
			$query_params['timeMax'] = $time_max;
		}

		$api_endpoint = 'https://www.googleapis.com/calendar/v3/calendars/'
		 . rawurlencode( $calendar_id )
		 . '/events?' . http_build_query( $query_params );

		$http_response = wp_remote_get(
			$api_endpoint,
			array(
				'timeout' => 20,
				'headers' => array( 'Accept' => 'application/json' ),
			)
		);

		if ( is_wp_error( $http_response ) ) {
			return array( 'error' => $http_response->get_error_message() );
		}

		$http_code = (int) wp_remote_retrieve_response_code( $http_response );
		$body = wp_remote_retrieve_body( $http_response );
		$data = json_decode( $body, true );

		if ( 200 !== $http_code ) {
			$api_error = isset( $data['error']['message'] )
				? $data['error']['message']
				: sprintf(
					/* translators: %d: HTTP status code */
					__( 'Google Calendar API returned HTTP %d. Check your Calendar ID and API Key.', 'gcal-events' ),
					$http_code
				);
			return array( 'error' => $api_error );
		}

		if ( JSON_ERROR_NONE !== json_last_error() ) {
			return array( 'error' => __( 'Failed to decode Google Calendar API response.', 'gcal-events' ) );
		}

		$events = array();
		if ( ! empty( $data['items'] ) && is_array( $data['items'] ) ) {
			foreach ( $data['items'] as $item ) {
				// Skip cancelled events.
				if ( isset( $item['status'] ) && 'cancelled' === $item['status'] ) {
					continue;
				}
				$normalised = $this->normalise_api_event( $item );
				if ( null !== $normalised ) {
					$events[] = $normalised;
				}
			}
		}

		return array( 'events' => $events );
	}

	/**
	 * Fetch and parse events from a public ICS file URL.
	 *
	 * @param string $ics_url Public URL of the .ics / iCalendar file.
	 * @param array $args {
	 * Optional arguments.
	 * @type bool $show_past Include events whose end time is in the past.
	 * }
	 * @return array {
	 * Result array.
	 * @type array $events Sorted normalised event array. Present on success.
	 * @type string $error Error message. Present on failure.
	 * }
	 */
	public function fetch_from_ics( $ics_url, array $args = array() ) {
		if ( empty( $ics_url ) ) {
			return array( 'error' => __( 'ICS URL is required.', 'gcal-events' ) );
		}

		if ( ! filter_var( $ics_url, FILTER_VALIDATE_URL ) ) {
			return array( 'error' => __( 'The provided ICS URL is not valid.', 'gcal-events' ) );
		}

		$http_response = wp_remote_get(
			$ics_url,
			array(
				'timeout' => 30,
				'headers' => array( 'Accept' => 'text/calendar, */*' ),
			)
		);

		if ( is_wp_error( $http_response ) ) {
			return array( 'error' => $http_response->get_error_message() );
		}

		$http_code = (int) wp_remote_retrieve_response_code( $http_response );
		if ( 200 !== $http_code ) {
			return array(
				'error' => sprintf(
					/* translators: %d: HTTP status code */
					__( 'Failed to download ICS file (HTTP %d). Please check the URL.', 'gcal-events' ),
					$http_code
				),
			);
		}

		$body = wp_remote_retrieve_body( $http_response );
		if ( empty( $body ) ) {
			return array( 'error' => __( 'The ICS file is empty.', 'gcal-events' ) );
		}

		// Quick sanity check before full parse.
		if ( false === strpos( $body, 'BEGIN:VCALENDAR' ) ) {
			return array( 'error' => __( 'The URL does not appear to contain a valid iCalendar (ICS) file.', 'gcal-events' ) );
		}

		$parser = new WP_GCalEvents_ICS_Parser();
		$all_events = $parser->parse( $body );
		$show_past = ! empty( $args['show_past'] );
		$now = time();
		$events = array();

		foreach ( $all_events as $event ) {
			if ( ! $show_past && $event['end_timestamp'] < $now ) {
				continue;
			}
			$events[] = $event;
		}

		// Sort ascending by start time.
		usort( $events, static function ( $a, $b ) {
			return $a['start_timestamp'] <=> $b['start_timestamp'];
		} );

		return array( 'events' => $events );
	}

	/**
	 * Filter an event array by a specific field.
	 *
	 * Supports both wildcard (substring) and exact matching (case-insensitive).
	 *
	 * @param array $events Normalised event array.
	 * @param string $filter_text Text to search for.
	 * @param string $filter_field Field to search: 'summary'|'title', 'description', 'location'.
	 * @param bool $exact_match If true, require an exact (case-insensitive) match.
	 * @return array Filtered event array (re-indexed).
	 */
	public function filter_events( array $events, $filter_text, $filter_field = 'summary', $exact_match = false ) {
		if ( '' === trim( $filter_text ) ) {
			return $events;
		}

		// Map editor field names to the normalised array keys.
		$field_map = array(
			'summary' => 'title',
			'title' => 'title',
			'description' => 'description',
			'location' => 'location',
		);

		$field = $field_map[ $filter_field ] ?? 'title';
		$filter_text_lower = strtolower( $filter_text );

		$filtered = array_filter( $events, static function ( $event ) use ( $field, $filter_text, $filter_text_lower, $exact_match ) {
			$value = strtolower( (string) ( $event[ $field ] ?? '' ) );

			return $exact_match
				? $value === $filter_text_lower
				: false !== strpos( $value, $filter_text_lower );
		} );

		return array_values( $filtered );
	}

	/**
	 * Restrict events to a past/future window around the current time.
	 *
	 * Events whose start is later than the future cutoff are dropped; events
	 * whose end is earlier than the past cutoff are dropped. A unit of 'all'
	 * (or a non-positive value) disables that side of the window, leaving it
	 * unbounded.
	 *
	 * @param array $events Normalised event array.
	 * @param array $args {
	 * Optional window bounds.
	 * @type string $future_unit 'weeks'|'months'|'years'|'all'. Default 'all'.
	 * @type int $future_value Number of future units. Default 0.
	 * @type string $past_unit 'weeks'|'months'|'years'|'all'. Default 'all'.
	 * @type int $past_value Number of past units. Default 0.
	 * }
	 * @return array Windowed event array (re-indexed).
	 */
	public function limit_events_by_window( array $events, array $args = array() ) {
		$now = time();
		$future_unit = $args['future_unit'] ?? 'all';
		$future_value = max( 0, (int) ( $args['future_value'] ?? 0 ) );
		$past_unit = $args['past_unit'] ?? 'all';
		$past_value = max( 0, (int) ( $args['past_value'] ?? 0 ) );

		$units = array( 'weeks', 'months', 'years' );

		$future_cutoff = ( in_array( $future_unit, $units, true ) && $future_value > 0 )
			? strtotime( "+{$future_value} {$future_unit}", $now )
			: null;
		$past_cutoff = ( in_array( $past_unit, $units, true ) && $past_value > 0 )
			? strtotime( "-{$past_value} {$past_unit}", $now )
			: null;

		// Nothing to bound — return as-is.
		if ( null === $future_cutoff && null === $past_cutoff ) {
			return $events;
		}

		$windowed = array_filter( $events, static function ( $event ) use ( $future_cutoff, $past_cutoff ) {
			$start = (int) ( $event['start_timestamp'] ?? 0 );
			$end = (int) ( $event['end_timestamp'] ?? $start );

			if ( null !== $future_cutoff && $start > $future_cutoff ) {
				return false;
			}
			if ( null !== $past_cutoff && $end < $past_cutoff ) {
				return false;
			}
			return true;
		} );

		return array_values( $windowed );
	}

	// ---------------------------------------------------------------------------
	// Private Helpers
	// ---------------------------------------------------------------------------

	/**
	 * Normalise a single Google Calendar API event item into our common format.
	 *
	 * @param array $item Raw item from the API `items` array.
	 * @return array|null Normalised event, or null if the item is invalid.
	 */
	private function normalise_api_event( array $item ) {
		if ( empty( $item['start'] ) ) {
			return null;
		}

		$start_info = $item['start'];
		$end_info = $item['end'] ?? $item['start'];

		/*
		 * The API uses `date` for all-day events and `dateTime` for timed events.
		 * All-day events carry no timezone in the API response.
		 */
		$is_all_day = isset( $start_info['date'] ) && ! isset( $start_info['dateTime'] );

		if ( $is_all_day ) {
			$start_str = $start_info['date'];
			$end_str = $end_info['date'] ?? $start_str;
		} else {
			$start_str = $start_info['dateTime'] ?? '';
			$end_str = $end_info['dateTime'] ?? $start_str;
		}

		if ( '' === $start_str ) {
			return null;
		}

		$start_ts = strtotime( $start_str );
		$end_ts = strtotime( $end_str );

		if ( false === $start_ts ) {
			return null;
		}

		$description = $item['description'] ?? '';
		$location = $item['location'] ?? '';
		$meeting = $this->extract_conference_info( $item, $description, $location );

		return array(
			'id' => sanitize_text_field( $item['id'] ?? uniqid( 'gcal_', true ) ),
			'title' => $item['summary'] ?? '',
			'description' => $description,
			'location' => $location,
			'meeting_url' => $meeting['url'],
			'meeting_label' => $meeting['label'],
			'all_day' => $is_all_day,
			'start_timestamp' => $start_ts,
			'end_timestamp' => ( false !== $end_ts ) ? $end_ts : $start_ts,
		);
	}

	/**
	 * Determine the virtual meeting link attached to a Google Calendar event.
	 *
	 * Checks, in order of reliability:
	 * 1. conferenceData.entryPoints — the canonical source; the "video" entry
	 * point carries the join URI and the solution supplies the name.
	 * 2. hangoutLink — the legacy field still returned for Meet events.
	 * 3. The location and description bodies, for events where the organiser
	 * pasted a Zoom/Teams/etc. link rather than using a Google conference.
	 *
	 * @param array $item Raw item from the API `items` array.
	 * @param string $description Event description.
	 * @param string $location Event location.
	 * @return array{url:string,label:string} Empty strings when none is found.
	 */
	private function extract_conference_info( array $item, $description, $location ) {
		$conference = $item['conferenceData'] ?? array();
		$solution = isset( $conference['conferenceSolution']['name'] )
			? (string) $conference['conferenceSolution']['name']
			: '';

		if ( ! empty( $conference['entryPoints'] ) && is_array( $conference['entryPoints'] ) ) {
			foreach ( $conference['entryPoints'] as $entry_point ) {
				if ( empty( $entry_point['uri'] ) || 'video' !== ( $entry_point['entryPointType'] ?? '' ) ) {
					continue;
				}

				$url = esc_url_raw( $entry_point['uri'] );
				if ( '' === $url ) {
					continue;
				}

				// Prefer Google's own name for the service; fall back to host matching.
				$label = '' !== $solution ? $solution : wp_gcal_events_meeting_label_for_url( $url );

				return array(
					'url' => $url,
					'label' => '' !== $label ? $label : __( 'Online Meeting', 'wp-gcal-events' ),
				);
			}
		}

		if ( ! empty( $item['hangoutLink'] ) ) {
			$url = esc_url_raw( $item['hangoutLink'] );
			$label = '' !== $solution ? $solution : wp_gcal_events_meeting_label_for_url( $url );

			if ( '' !== $url ) {
				return array(
					'url' => $url,
					'label' => '' !== $label ? $label : __( 'Online Meeting', 'wp-gcal-events' ),
				);
			}
		}

		// Fall back to any recognised conferencing URL pasted into the event.
		$found = wp_gcal_events_find_meeting_in_text( $location );
		if ( '' === $found['url'] ) {
			$found = wp_gcal_events_find_meeting_in_text( $description );
		}

		return $found;
	}
}