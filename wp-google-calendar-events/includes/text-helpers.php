<?php
/**
 * Text / HTML Helpers
 *
 * Utilities for preparing event descriptions for display. Calendar
 * descriptions arrive as rich text (the Google Calendar API returns HTML;
 * ICS feeds usually return plain text with newlines), so the display copy is
 * sanitised rather than escaped, and can optionally be shortened to a word or
 * character budget without breaking the surrounding markup.
 *
 * @package WP_Google_Calendar_Events
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Truncate an HTML string to a word or character budget.
 *
 * Only text counts toward the budget — tags pass through untouched — so the
 * markup structure survives the cut. Text is entity-decoded before counting
 * (so "&amp;" costs one character, not five) and re-escaped on the way out.
 * Callers are expected to run the result through force_balance_tags() and
 * wp_kses_post(); see wp_gcal_events_description_html().
 *
 * @param string $html Source HTML (or plain text).
 * @param string $limit_type 'characters', 'words', or anything else for no limit.
 * @param int $limit_value Budget size. Values below 1 disable the limit.
 * @return string Truncated HTML with text portions escaped.
 */
function wp_gcal_events_trim_html( $html, $limit_type = 'none', $limit_value = 0 ) {
	$html = (string) $html;
	$limit_value = (int) $limit_value;
	$unlimited = ! in_array( $limit_type, array( 'characters', 'words' ), true ) || $limit_value < 1;

	// Split into alternating text and tag chunks, keeping the tags.
	$chunks = preg_split(
		'/(<[^>]*>)/',
		$html,
		-1,
		PREG_SPLIT_DELIM_CAPTURE | PREG_SPLIT_NO_EMPTY
	);

	if ( empty( $chunks ) ) {
		return '';
	}

	$output = '';
	$used = 0;
	$truncated = false;

	foreach ( $chunks as $chunk ) {
		// Tags are copied verbatim and cost nothing against the budget.
		if ( preg_match( '/^<[^>]*>$/', $chunk ) ) {
			$output .= $chunk;
			continue;
		}

		$text = html_entity_decode( $chunk, ENT_QUOTES, 'UTF-8' );

		if ( $unlimited ) {
			$output .= esc_html( $text );
			continue;
		}

		if ( 'words' === $limit_type ) {
			// Keep the whitespace pieces so spacing survives the round trip.
			$pieces = preg_split( '/(\s+)/u', $text, -1, PREG_SPLIT_DELIM_CAPTURE | PREG_SPLIT_NO_EMPTY );
			$kept = '';

			foreach ( (array) $pieces as $piece ) {
				if ( '' === trim( $piece ) ) {
					$kept .= $piece;
					continue;
				}

				if ( $used >= $limit_value ) {
					$truncated = true;
					break;
				}

				$kept .= $piece;
				$used++;
			}

			$output .= esc_html( $kept );

			if ( $truncated ) {
				break;
			}

			continue;
		}

		/*
		 * --- Character budget ---
		 * mb_strlen()/mb_substr() are safe to call unconditionally: WordPress
		 * polyfills both in wp-includes/compat.php when ext-mbstring is absent.
		 */
		$length = mb_strlen( $text, 'UTF-8' );

		if ( $used + $length <= $limit_value ) {
			$used += $length;
			$output .= esc_html( $text );
			continue;
		}

		$remaining = $limit_value - $used;
		$cut = mb_substr( $text, 0, $remaining, 'UTF-8' );

		/*
		 * Back off to the previous word boundary, but only when the cut landed
		 * mid-word — if the next character is whitespace the last word is
		 * already complete and dropping it would lose a word for nothing.
		 */
		$next_char = mb_substr( $text, $remaining, 1, 'UTF-8' );

		$mid_word = ( '' !== $next_char && '' !== trim( $next_char ) );

		if ( $mid_word
			&& preg_match( '/^(.*)\s\S*$/us', $cut, $matches )
			&& '' !== trim( $matches[1] ) ) {
			$cut = $matches[1];
		}

		$output .= esc_html( rtrim( $cut ) );
		$truncated = true;
		break;
	}

	if ( $truncated ) {
		$output = rtrim( $output ) . '&hellip;';
	}

	return $output;
}

/**
 * Prepare an event description for display.
 *
 * Applies the configured length limit, converts newlines in plain-text
 * descriptions to line breaks, balances any tags left open by the cut, and
 * sanitises the result with wp_kses_post() — the description comes from a
 * remote calendar, so it is never trusted as-is.
 *
 * @param string $description Raw description from the calendar.
 * @param string $limit_type 'none', 'characters', or 'words'.
 * @param int $limit_value Budget size.
 * @return string Sanitised HTML ready for output.
 */
function wp_gcal_events_description_html( $description, $limit_type = 'none', $limit_value = 0 ) {
	$description = (string) $description;

	if ( '' === trim( $description ) ) {
		return '';
	}

	// ICS descriptions are plain text; their newlines carry the formatting.
	$is_plain_text = ( $description === wp_strip_all_tags( $description ) );

	$html = wp_gcal_events_trim_html( $description, $limit_type, $limit_value );

	if ( $is_plain_text ) {
		$html = nl2br( $html );
	}

	return wp_kses_post( force_balance_tags( $html ) );
}
