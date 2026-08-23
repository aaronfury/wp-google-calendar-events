<?php
/**
 * Virtual Meeting Helpers
 *
 * Shared utilities for recognising virtual meeting (video conference) links in
 * calendar data, regardless of whether the event came from the Google Calendar
 * API or from a parsed ICS file.
 *
 * @package WP_Google_Calendar_Events
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Map of known conferencing hosts to their human-readable service names.
 *
 * Matching is performed on the URL host, either exactly or as a domain suffix,
 * so "us02web.zoom.us" matches the "zoom.us" entry.
 *
 * @return array<string,string> Host suffix => service label.
 */
function wp_gcal_events_meeting_host_map() {
	$map = array(
		'meet.google.com' => 'Google Meet',
		'hangouts.google.com' => 'Google Hangouts',
		'zoom.us' => 'Zoom',
		'zoomgov.com' => 'Zoom',
		'teams.microsoft.com' => 'Microsoft Teams',
		'teams.live.com' => 'Microsoft Teams',
		'webex.com' => 'Webex',
		'gotomeeting.com' => 'GoTo Meeting',
		'gotomeet.me' => 'GoTo Meeting',
		'chime.aws' => 'Amazon Chime',
		'bluejeans.com' => 'BlueJeans',
		'whereby.com' => 'Whereby',
		'meet.jit.si' => 'Jitsi Meet',
		'join.skype.com' => 'Skype',
		'ringcentral.com' => 'RingCentral',
		'8x8.vc' => '8x8 Meet',
		'discord.gg' => 'Discord',
	);

	/**
	 * Filter the recognised virtual meeting hosts.
	 *
	 * @param array<string,string> $map Host suffix => service label.
	 */
	return (array) apply_filters( 'wp_gcal_events_meeting_hosts', $map );
}

/**
 * Return the service label for a meeting URL, or an empty string if the URL
 * does not belong to a recognised conferencing service.
 *
 * @param string $url Candidate meeting URL.
 * @return string Service label (e.g. "Google Meet"), or '' when unknown.
 */
function wp_gcal_events_meeting_label_for_url( $url ) {
	$host = wp_parse_url( (string) $url, PHP_URL_HOST );

	if ( empty( $host ) ) {
		return '';
	}

	$host = strtolower( $host );

	foreach ( wp_gcal_events_meeting_host_map() as $suffix => $label ) {
		if ( $host === $suffix || substr( $host, -( strlen( $suffix ) + 1 ) ) === '.' . $suffix ) {
			return $label;
		}
	}

	return '';
}

/**
 * Scan a block of text for the first recognised virtual meeting URL.
 *
 * Google's ICS feeds embed the Meet link inside the (HTML-ish) DESCRIPTION
 * body, so this is the fallback used when no dedicated conference property is
 * present.
 *
 * @param string $text Text to scan (description, location, …).
 * @return array{url:string,label:string} Empty strings when nothing is found.
 */
function wp_gcal_events_find_meeting_in_text( $text ) {
	$text = (string) $text;

	if ( '' === $text || false === strpos( $text, 'http' ) ) {
		return array(
			'url' => '',
			'label' => '',
		);
	}

	// Grab every http(s) URL, stopping at whitespace, quotes, or angle brackets.
	if ( preg_match_all( '#https?://[^\s<>"\'\)\]]+#i', $text, $matches ) ) {
		foreach ( $matches[0] as $candidate ) {
			// Trim trailing punctuation that commonly abuts a URL in prose.
			$candidate = rtrim( $candidate, '.,;:' );
			$label = wp_gcal_events_meeting_label_for_url( $candidate );

			if ( '' !== $label ) {
				return array(
					'url' => esc_url_raw( $candidate ),
					'label' => $label,
				);
			}
		}
	}

	return array(
		'url' => '',
		'label' => '',
	);
}

/**
 * Compose the description used for calendar exports.
 *
 * Appends a "Google Meet: https://…" style line so the joining link travels
 * with the event into Google Calendar, Outlook, Yahoo, and .ics downloads.
 * The line is skipped when the URL already appears in the description.
 *
 * @param string $description Event description.
 * @param string $meeting_url Virtual meeting URL ('' when none).
 * @param string $meeting_label Service label (e.g. "Google Meet").
 * @return string Description for export payloads.
 */
function wp_gcal_events_export_description( $description, $meeting_url, $meeting_label ) {
	$description = (string) $description;

	if ( '' === $meeting_url || false !== strpos( $description, $meeting_url ) ) {
		return $description;
	}

	$label = '' !== $meeting_label ? $meeting_label : __( 'Online Meeting', 'wp-gcal-events' );
	$line = sprintf(
		/* translators: 1: meeting service name, 2: meeting URL */
		__( 'Join %1$s: %2$s', 'wp-gcal-events' ),
		$label,
		$meeting_url
	);

	return '' !== trim( $description ) ? $description . "\n\n" . $line : $line;
}

/**
 * Compose the location used for calendar exports.
 *
 * When an event has no physical location but does have a virtual meeting, the
 * service name is used as the location so destination calendars show something
 * meaningful (e.g. "Google Meet") instead of a blank field.
 *
 * @param string $location Event location.
 * @param string $meeting_url Virtual meeting URL ('' when none).
 * @param string $meeting_label Service label (e.g. "Google Meet").
 * @return string Location for export payloads.
 */
function wp_gcal_events_export_location( $location, $meeting_url, $meeting_label ) {
	$location = (string) $location;

	if ( '' !== trim( $location ) || '' === $meeting_url ) {
		return $location;
	}

	return '' !== $meeting_label ? $meeting_label : __( 'Online Meeting', 'wp-gcal-events' );
}
