<?php
/**
 * ICS (iCalendar) File Parser
 *
 * Parses VCALENDAR/VEVENT data according to RFC 5545.
 * Handles: line unfolding, property parameters, DATE and DATETIME value types,
 * TZID-qualified datetimes, UTC datetimes, and ICS text escaping.
 *
 * @package WP_Google_Calendar_Events
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class WP_GCalEvents_ICS_Parser {

	/**
	 * Parse raw ICS file content into an array of normalised event arrays.
	 *
	 * @param string $ics_content Raw ICS file content.
	 * @return array Array of normalised event arrays.
	 */
	public function parse( $ics_content ) {
		if ( empty( $ics_content ) ) {
			return array();
		}

		// Normalise line endings to LF only.
		$ics_content = str_replace( "\r\n", "\n", $ics_content );
		$ics_content = str_replace( "\r", "\n", $ics_content );

		/*
		 * Unfold lines per RFC 5545 § 3.1.
		 * A content line may be "folded" by inserting a CRLF immediately
		 * followed by a single WSP (space or tab). Unfolding removes
		 * that line break and whitespace.
		 */
		$ics_content = preg_replace( '/\n[ \t]/', '', $ics_content );

		$events = array();
		$lines = explode( "\n", $ics_content );
		$in_vevent = false;
		$current_event = array();

		foreach ( $lines as $line ) {
			$line = rtrim( $line ); // Remove trailing CR / whitespace.

			if ( 'BEGIN:VEVENT' === $line ) {
				$in_vevent = true;
				$current_event = array();
				continue;
			}

			if ( 'END:VEVENT' === $line ) {
				$in_vevent = false;
				if ( ! empty( $current_event ) ) {
					$event = $this->process_vevent( $current_event );
					if ( null !== $event ) {
						$events[] = $event;
					}
				}
				continue;
			}

			if ( $in_vevent && '' !== $line ) {
				$this->parse_property_line( $line, $current_event );
			}
		}

		return $events;
	}

	// ---------------------------------------------------------------------------
	// Private: Property Parsing
	// ---------------------------------------------------------------------------

	/**
	 * Parse a single property line and add it to the current event buffer.
	 *
	 * Format: PROPNAME[;PARAM=VALUE[;…]]:property-value
	 * e.g. DTSTART;TZID=America/New_York:20231015T100000
	 *
	 * @param string $line The ICS property line.
	 * @param array &$event_buffer Reference to the accumulator for the current VEVENT.
	 */
	private function parse_property_line( $line, array &$event_buffer ) {
		// The first bare colon separates the property descriptor from the value.
		$colon_pos = strpos( $line, ':' );
		if ( false === $colon_pos ) {
			return; // Malformed line; skip.
		}

		$descriptor = substr( $line, 0, $colon_pos );
		$raw_value = substr( $line, $colon_pos + 1 );

		// Split descriptor into property name + optional parameters.
		$parts = explode( ';', $descriptor );
		$property_name = strtoupper( $parts[0] );

		// Collect parameters (PARAM=VALUE pairs).
		$params = array();
		for ( $i = 1; $i < count( $parts ); $i++ ) {
			$kv = explode( '=', $parts[ $i ], 2 );
			if ( 2 === count( $kv ) ) {
				$params[ strtoupper( $kv[0] ) ] = $kv[1];
			}
		}

		$event_buffer[ $property_name ] = array(
			'value' => $this->unescape_ics_text( $raw_value ),
			'params' => $params,
		);
	}

	/**
	 * Unescape special characters in ICS text values per RFC 5545 § 3.3.11.
	 *
	 * @param string $value Raw property value.
	 * @return string Unescaped value.
	 */
	private function unescape_ics_text( $value ) {
		// Order matters: handle \\ first to avoid double-processing.
		$value = str_replace( '\\\\', "\x00BSLASH\x00", $value ); // Temporary placeholder.
		$value = str_replace( array( '\\n', '\\N' ), "\n", $value );
		$value = str_replace( '\\,', ',', $value );
		$value = str_replace( '\\;', ';', $value );
		$value = str_replace( "\x00BSLASH\x00", '\\', $value );
		return $value;
	}

	// ---------------------------------------------------------------------------
	// Private: VEVENT Processor
	// ---------------------------------------------------------------------------

	/**
	 * Convert a raw VEVENT property buffer into a normalised event array.
	 *
	 * Returns null if the event lacks a required DTSTART.
	 *
	 * @param array $raw_props Raw property buffer from parse().
	 * @return array|null Normalised event or null.
	 */
	private function process_vevent( array $raw_props ) {
		// DTSTART is mandatory per RFC 5545 § 3.6.1.
		if ( ! isset( $raw_props['DTSTART'] ) ) {
			return null;
		}

		$dtstart_entry = $raw_props['DTSTART'];
		$dtend_entry = $raw_props['DTEND'] ?? $dtstart_entry;

		$start_value = $dtstart_entry['value'];
		$start_params = $dtstart_entry['params'];
		$end_value = $dtend_entry['value'];
		$end_params = $dtend_entry['params'];

		/*
		 * Determine if this is an all-day (DATE) event.
		 * Indicators:
		 * - Explicit VALUE=DATE parameter.
		 * - DTSTART value is exactly 8 characters (YYYYMMDD) with no T.
		 */
		$is_all_day = (
			( isset( $start_params['VALUE'] ) && 'DATE' === strtoupper( $start_params['VALUE'] ) )
			|| ( 8 === strlen( $start_value ) && false === strpos( $start_value, 'T' ) )
		);

		$start_ts = $this->parse_ics_datetime( $start_value, $start_params );
		$end_ts = $this->parse_ics_datetime( $end_value, $end_params );

		if ( false === $start_ts ) {
			return null; // Unparseable start date; skip the event.
		}

		// Fallback end timestamp to start if the end could not be parsed.
		if ( false === $end_ts ) {
			$end_ts = $start_ts;
		}

		$description = $this->get_prop( $raw_props, 'DESCRIPTION', '' );
		$location = $this->get_prop( $raw_props, 'LOCATION', '' );
		$meeting = $this->extract_conference_info( $raw_props, $description, $location );

		return array(
			'id' => $this->get_prop( $raw_props, 'UID', wp_generate_uuid4() ),
			'title' => $this->get_prop( $raw_props, 'SUMMARY', '' ),
			'description' => $description,
			'location' => $location,
			'meeting_url' => $meeting['url'],
			'meeting_label' => $meeting['label'],
			'all_day' => $is_all_day,
			'start_timestamp' => $start_ts,
			'end_timestamp' => $end_ts,
		);
	}

	/**
	 * Determine the virtual meeting link attached to a VEVENT.
	 *
	 * Checks, in order:
	 * 1. X-GOOGLE-CONFERENCE — the Meet link Google writes into its ICS feeds.
	 * 2. CONFERENCE (RFC 7986) — the standard conferencing property.
	 * 3. LOCATION, then DESCRIPTION, for links pasted in by the organiser.
	 *
	 * @param array $raw_props Raw property buffer for the VEVENT.
	 * @param string $description Event description.
	 * @param string $location Event location.
	 * @return array{url:string,label:string} Empty strings when none is found.
	 */
	private function extract_conference_info( array $raw_props, $description, $location ) {
		foreach ( array( 'X-GOOGLE-CONFERENCE', 'CONFERENCE' ) as $property ) {
			$value = trim( $this->get_prop( $raw_props, $property, '' ) );

			if ( '' === $value ) {
				continue;
			}

			$url = esc_url_raw( $value );
			if ( '' === $url ) {
				continue;
			}

			$label = wp_gcal_events_meeting_label_for_url( $url );

			// CONFERENCE may carry a human-readable name in its LABEL parameter.
			if ( '' === $label && ! empty( $raw_props[ $property ]['params']['LABEL'] ) ) {
				$label = $raw_props[ $property ]['params']['LABEL'];
			}

			return array(
				'url' => $url,
				'label' => '' !== $label ? $label : __( 'Online Meeting', 'wp-gcal-events' ),
			);
		}

		$found = wp_gcal_events_find_meeting_in_text( $location );
		if ( '' === $found['url'] ) {
			$found = wp_gcal_events_find_meeting_in_text( $description );
		}

		return $found;
	}

	/**
	 * Convenience method: get a property value from the raw buffer.
	 *
	 * @param array $raw Property buffer.
	 * @param string $key Property name (uppercase).
	 * @param mixed $default Default value if property is absent.
	 * @return mixed
	 */
	private function get_prop( array $raw, $key, $default = '' ) {
		return isset( $raw[ $key ] ) ? $raw[ $key ]['value'] : $default;
	}

	// ---------------------------------------------------------------------------
	// Private: Date/Time Parser
	// ---------------------------------------------------------------------------

	/**
	 * Parse an ICS date or datetime string into a Unix timestamp.
	 *
	 * Supported formats:
	 * DATE : YYYYMMDD
	 * DATETIME : YYYYMMDDTHHmmssZ (UTC)
	 * DATETIME : YYYYMMDDTHHmmss (local / floating)
	 * DATETIME : YYYYMMDDTHHmmss + TZID param (named timezone)
	 *
	 * @param string $value The raw date/datetime string.
	 * @param array $params Property parameters (may contain TZID).
	 * @return int|false Unix timestamp, or false on parse failure.
	 */
	private function parse_ics_datetime( $value, array $params = array() ) {
		$value = trim( $value );

		if ( '' === $value ) {
			return false;
		}

		// --- DATE: YYYYMMDD ---
		if ( preg_match( '/^(\d{4})(\d{2})(\d{2})$/', $value, $m ) ) {
			// Use mktime with the local/WordPress timezone to get midnight.
			return mktime( 0, 0, 0, (int) $m[2], (int) $m[3], (int) $m[1] );
		}

		// --- DATETIME: YYYYMMDDTHHmmss[Z] ---
		if ( preg_match( '/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/', $value, $m ) ) {
			$y = (int) $m[1];
			$mo = (int) $m[2];
			$d = (int) $m[3];
			$h = (int) $m[4];
			$mi = (int) $m[5];
			$s = (int) $m[6];
			$is_utc = 'Z' === $m[7];

			if ( $is_utc ) {
				// UTC timestamp.
				return gmmktime( $h, $mi, $s, $mo, $d, $y );
			}

			// Named timezone via TZID parameter.
			if ( ! empty( $params['TZID'] ) ) {
				try {
					$tz = new DateTimeZone( $params['TZID'] );
					$dt = new DateTime(
						sprintf( '%04d-%02d-%02dT%02d:%02d:%02d', $y, $mo, $d, $h, $mi, $s ),
						$tz
					);
					return $dt->getTimestamp();
				} catch ( Exception $e ) {
					// Fall through to WordPress timezone.
				}
			}

			// Floating / local time — use the WordPress-configured timezone.
			try {
				$wp_tz = wp_timezone();
				$dt = new DateTime(
					sprintf( '%04d-%02d-%02dT%02d:%02d:%02d', $y, $mo, $d, $h, $mi, $s ),
					$wp_tz
				);
				return $dt->getTimestamp();
			} catch ( Exception $e ) {
				// Last resort: PHP local time.
				return mktime( $h, $mi, $s, $mo, $d, $y );
			}
		}

		// --- Fallback: let PHP try to parse it ---
		$ts = strtotime( $value );
		return ( false !== $ts ) ? $ts : false;
	}
}