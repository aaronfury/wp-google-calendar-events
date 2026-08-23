/**
 * Google Calendar Events Block — Editor Component
 *
 * Renders the block inspector controls (sidebar settings panels) and a
 * live server-side preview of the block output via ServerSideRender.
 * A debounce prevents API calls on every keystroke.
 */

import { __, sprintf } from '@wordpress/i18n';
import { useBlockProps, InspectorControls } from '@wordpress/block-editor';
import {
	PanelBody,
	TextControl,
	ToggleControl,
	SelectControl,
	RangeControl,
	RadioControl,
	Spinner,
	Notice,
	__experimentalSpacer as Spacer,
} from '@wordpress/components';
import ServerSideRender from '@wordpress/server-side-render';
import { Fragment, useState, useEffect, useRef } from '@wordpress/element';
import { useDebounce } from '@wordpress/compose';
import { renderCalendarBlock } from './block-renderer';

const BLOCK_NAME = 'wp-gcal-events/calendar-events';

export default function Edit( { attributes, setAttributes } ) {
	const blockProps = useBlockProps( {
		className: 'wp-gcal-events-editor-wrapper',
	} );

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
		descriptionLimitType,
		descriptionLimitValue,
		showVirtualMeeting,
		eventsPerPage,
		layoutStyle,
		showMonthPicker,
		showPagination,
		dateFormat,
		futureUnit,
		futureValue,
		pastUnit,
		pastValue,
	} = attributes;

	/*
	 * Debounced attributes for ServerSideRender.
	 * The sidebar controls update immediately (good UX), but the preview
	 * only re-fetches after 900 ms of no changes to avoid hammering the
	 * Google Calendar API on every keystroke.
	 */
	const [ previewAttributes, setPreviewAttributes ] = useState( attributes );
	const debouncedSetPreview = useDebounce( setPreviewAttributes, 900 );

	useEffect( () => {
		debouncedSetPreview( { ...attributes } );
	}, [ JSON.stringify( attributes ) ] ); // stringify to do value comparison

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
	const previewRef = useRef( null );

	useEffect( () => {
		const wrapper = previewRef.current;
		if ( ! wrapper ) return;

		const renderPreview = () => {
			const block = wrapper.querySelector( '.wp-gcal-events-block' );
			// Skip notices/errors/empty states (no data payload) and blocks
			// we've already rendered (guards against our own DOM mutations
			// re-triggering the observer).
			if ( ! block || block.dataset.gcalRendered ) return;
			if ( ! block.querySelector( '.wp-gcal-events-data' ) ) return;

			block.dataset.gcalRendered = '1';
			renderCalendarBlock( block );
		};

		const observer = new MutationObserver( renderPreview );
		observer.observe( wrapper, { childList: true, subtree: true } );
		renderPreview(); // In case SSR content is already present.

		return () => observer.disconnect();
	}, [] );

	return (
		<Fragment>
			<InspectorControls>
				<PanelBody
					title={ __( 'Calendar Source', 'wp-gcal-events' ) }
					initialOpen={ true }
				>
					<RadioControl
						label={ __( 'Source type', 'wp-gcal-events' ) }
						selected={ sourceType }
						options={ [
							{
								label: __( 'Google Calendar API', 'wp-gcal-events' ),
								value: 'api',
							},
							{
								label: __( 'Public ICS File URL', 'wp-gcal-events' ),
								value: 'ics',
							},
						] }
						onChange={ ( value ) => setAttributes( { sourceType: value } ) }
					/>

					{ 'ics' === sourceType && (
						<TextControl
							label={ __( 'ICS File URL', 'wp-gcal-events' ) }
							value={ icsUrl }
							onChange={ ( value ) => setAttributes( { icsUrl: value } ) }
							placeholder="https://example.com/calendar.ics"
							help={ __(
								'Enter the publicly accessible URL of the ICS/iCal file.',
								'wp-gcal-events'
							) }
							type="url"
						/>
					) }

					{ 'api' === sourceType && (
						<Fragment>
							<TextControl
								label={ __( 'Calendar ID', 'wp-gcal-events' ) }
								value={ calendarId }
								onChange={ ( value ) =>
									setAttributes( { calendarId: value } )
								}
								placeholder="example@group.calendar.google.com"
								help={ __(
									'Found in Google Calendar → Settings → Integrate calendar.',
									'wp-gcal-events'
								) }
							/>
							<TextControl
								label={ __( 'API Key', 'wp-gcal-events' ) }
								value={ apiKey }
								onChange={ ( value ) =>
									setAttributes( { apiKey: value } )
								}
								type="password"
								help={ __(
									'Google Cloud Console API key with Calendar API (Read) access. Stored in post content — use a restricted key.',
									'wp-gcal-events'
								) }
							/>
							{ apiKey && (
								<Notice
									status="warning"
									isDismissible={ false }
									className="gcal-events-key-notice"
								>
									{ __(
										'Tip: Restrict this API key to the Calendar API and your domain in Google Cloud Console.',
										'gcal-events'
									) }
								</Notice>
							) }
						</Fragment>
					) }
				</PanelBody>

				<PanelBody
					title={ __( 'Event Filtering', 'gcal-events' ) }
					initialOpen={ false }
				>
					<ToggleControl
						label={ __( 'Enable event filter', 'gcal-events' ) }
						checked={ enableFilter }
						onChange={ ( value ) =>
							setAttributes( { enableFilter: value } )
						}
						help={ __(
							'Show only events whose title (or other field) matches the filter text below.',
							'gcal-events'
						) }
					/>

					{ enableFilter && (
						<Fragment>
							{ 'api' === sourceType && (
								<SelectControl
									label={ __( 'Filter by field', 'gcal-events' ) }
									value={ filterField }
									options={ [
										{
											label: __( 'Title / Summary', 'gcal-events' ),
											value: 'summary',
										},
										{
											label: __( 'Description', 'gcal-events' ),
											value: 'description',
										},
										{
											label: __( 'Location', 'gcal-events' ),
											value: 'location',
										},
									] }
									onChange={ ( value ) =>
										setAttributes( { filterField: value } )
									}
								/>
							) }

							{ 'ics' === sourceType && (
								<p className="wp-gcal-events-filter-note components-base-control__help">
									{ __(
										'ICS filtering applies to the event title only.',
										'wp-gcal-events'
									) }
								</p>
							) }

							<ToggleControl
								label={ __( 'Exact match', 'wp-gcal-events' ) }
								checked={ exactMatch }
								onChange={ ( value ) =>
									setAttributes( { exactMatch: value } )
								}
								help={
									exactMatch
										? __(
												'Only events with an exact (case-insensitive) match are shown.',
												'wp-gcal-events'
										 )
										: __(
												'Events containing the filter text anywhere are shown (substring match).',
												'wp-gcal-events'
										 )
								}
							/>

							<TextControl
								label={ __( 'Filter text', 'wp-gcal-events' ) }
								value={ filterText }
								onChange={ ( value ) =>
									setAttributes( { filterText: value } )
								}
								placeholder={ __(
									'e.g. Board Meeting',
									'wp-gcal-events'
								) }
								help={ __(
									'Leave blank to show all events.',
									'wp-gcal-events'
								) }
							/>
						</Fragment>
					) }
				</PanelBody>

				<PanelBody
					title={ __( 'Visible Fields', 'wp-gcal-events' ) }
					initialOpen={ false }
				>
					<ToggleControl
						label={ __( 'Show title', 'wp-gcal-events' ) }
						checked={ showTitle }
						onChange={ ( value ) =>
							setAttributes( { showTitle: value } )
						}
					/>
					<ToggleControl
						label={ __( 'Show date', 'wp-gcal-events' ) }
						checked={ showDate }
						onChange={ ( value ) =>
							setAttributes( { showDate: value } )
						}
					/>
					<ToggleControl
						label={ __( 'Show time', 'wp-gcal-events' ) }
						checked={ showTime }
						onChange={ ( value ) =>
							setAttributes( { showTime: value } )
						}
					/>
					<ToggleControl
						label={ __( 'Show location', 'wp-gcal-events' ) }
						checked={ showLocation }
						onChange={ ( value ) =>
							setAttributes( { showLocation: value } )
						}
					/>
					<ToggleControl
						label={ __( 'Show virtual meeting', 'wp-gcal-events' ) }
						checked={ showVirtualMeeting }
						onChange={ ( value ) =>
							setAttributes( { showVirtualMeeting: value } )
						}
						help={ __(
							'Show the video conference join link (Google Meet, Zoom, Teams, …) when the event has one. The link is always included in calendar exports.',
							'wp-gcal-events'
						) }
					/>
					<ToggleControl
						label={ __( 'Show description', 'wp-gcal-events' ) }
						checked={ showDescription }
						onChange={ ( value ) =>
							setAttributes( { showDescription: value } )
						}
						help={ __(
							'Descriptions are rendered as formatted text, keeping any links and styling from the calendar.',
							'wp-gcal-events'
						) }
					/>

					{ showDescription && (
						<Fragment>
							<SelectControl
								label={ __( 'Limit description length', 'wp-gcal-events' ) }
								value={ descriptionLimitType }
								options={ [
									{
										label: __( 'No limit', 'wp-gcal-events' ),
										value: 'none',
									},
									{
										label: __( 'By character count', 'wp-gcal-events' ),
										value: 'characters',
									},
									{
										label: __( 'By word count', 'wp-gcal-events' ),
										value: 'words',
									},
								] }
								onChange={ ( value ) => {
									// Keep the amount inside the new unit's range
									// (2000 characters is not a sane word count).
									const bounds =
										'words' === value
											? { min: 5, max: 300, fallback: 40 }
											: { min: 20, max: 2000, fallback: 200 };
									const inRange =
										descriptionLimitValue >= bounds.min &&
										descriptionLimitValue <= bounds.max;

									setAttributes( {
										descriptionLimitType: value,
										descriptionLimitValue: inRange
											? descriptionLimitValue
											: bounds.fallback,
									} );
								} }
								help={ __(
									'Only affects what is displayed — calendar exports always carry the full description.',
									'wp-gcal-events'
								) }
							/>

							{ 'none' !== descriptionLimitType && (
								<RangeControl
									label={
										'words' === descriptionLimitType
											? __( 'Maximum words', 'wp-gcal-events' )
											: __( 'Maximum characters', 'wp-gcal-events' )
									}
									value={ descriptionLimitValue }
									onChange={ ( value ) =>
										setAttributes( {
											descriptionLimitValue: value,
										} )
									}
									min={ 'words' === descriptionLimitType ? 5 : 20 }
									max={ 'words' === descriptionLimitType ? 300 : 2000 }
									step={ 'words' === descriptionLimitType ? 5 : 20 }
								/>
							) }
						</Fragment>
					) }
				</PanelBody>
				<PanelBody
					title={ __( 'Layout & Pagination', 'wp-gcal-events' ) }
					initialOpen={ false }
				>
					<SelectControl
						label={ __( 'Layout style', 'wp-gcal-events' ) }
						value={ layoutStyle }
						options={ [
							{
								label: __( 'List (full width)', 'wp-gcal-events' ),
								value: 'list',
							},
							{
								label: __( 'Compact (date badge)', 'wp-gcal-events' ),
								value: 'compact',
							},
						] }
						onChange={ ( value ) =>
							setAttributes( { layoutStyle: value } )
						}
					/>

					<ToggleControl
						label={ __( 'Show month picker', 'wp-gcal-events' ) }
						checked={ showMonthPicker }
						onChange={ ( value ) =>
							setAttributes( { showMonthPicker: value } )
						}
					/>

					<ToggleControl
						label={ __( 'Show pagination', 'wp-gcal-events' ) }
						checked={ showPagination }
						onChange={ ( value ) =>
							setAttributes( { showPagination: value } )
						}
					/>

					<SelectControl
						label={ __( 'Date format', 'wp-gcal-events' ) }
						value={ dateFormat }
						options={ [
							{ label: 'October 15, 2024', value: 'F j, Y' },
							{ label: 'Oct 15, 2024', value: 'M j, Y' },
							{ label: '10/15/2024', value: 'm/d/Y' },
							{ label: '15/10/2024', value: 'd/m/Y' },
							{ label: '2024-10-15', value: 'Y-m-d' },
							{ label: '15 October 2024', value: 'j F Y' },
						] }
						onChange={ ( value ) =>
							setAttributes( { dateFormat: value } )
						}
					/>

					<RangeControl
						label={ __( 'Events per page', 'wp-gcal-events' ) }
						value={ eventsPerPage }
						onChange={ ( value ) =>
							setAttributes( { eventsPerPage: value } )
						}
						min={ 1 }
						max={ 50 }
						step={ 1 }
					/>
				</PanelBody>

				<PanelBody
					title={ __( 'Event Date Range', 'wp-gcal-events' ) }
					initialOpen={ false }
				>
					{ /* How far into the future to show events. */ }
					<SelectControl
						label={ __( 'How far into the future', 'wp-gcal-events' ) }
						value={ futureUnit }
						options={ [
							{ label: __( 'Show only past events', 'wp-gcal-events' ), value: 'none' },
							{ label: __( 'All upcoming events', 'wp-gcal-events' ), value: 'all' },
							{ label: __( 'Weeks from now', 'wp-gcal-events' ), value: 'weeks' },
							{ label: __( 'Months from now', 'wp-gcal-events' ), value: 'months' },
							{ label: __( 'Years from now', 'wp-gcal-events' ), value: 'years' },
						] }
						onChange={ ( value ) =>
							setAttributes( { futureUnit: value } )
						}
					/>

					{ !['all','none'].includes( futureUnit ) && (
						<RangeControl
							label={ __( 'Amount', 'wp-gcal-events' ) }
							value={ futureValue }
							onChange={ ( value ) =>
								setAttributes( { futureValue: value } )
							}
							min={ 1 }
							max={ 60 }
							step={ 1 }
							help={ sprintf(
								/* translators: 1: number, 2: unit (weeks, months, years) */
								__( 'Showing events up to %1$d %2$s from now.', 'wp-gcal-events' ),
								futureValue,
								futureUnit
							) }
						/>
					) }

					<Spacer marginY={ 4 } />

					<SelectControl
						label={ __( 'How far into the past', 'wp-gcal-events' ) }
						value={ pastUnit }
						options={ [
							{ label: __( 'Show only upcoming events', 'wp-gcal-events' ), value: 'none' },
							{ label: __( 'All past events', 'wp-gcal-events' ), value: 'all' },
							{ label: __( 'Weeks ago', 'wp-gcal-events' ), value: 'weeks' },
							{ label: __( 'Months ago', 'wp-gcal-events' ), value: 'months' },
							{ label: __( 'Years ago', 'wp-gcal-events' ), value: 'years' },
						] }
						onChange={ ( value ) =>
							setAttributes( { pastUnit: value } )
						}
					/>

					{ !['all','none'].includes( pastUnit ) && (
						<RangeControl
							label={ __( 'Amount', 'wp-gcal-events' ) }
							value={ pastValue }
							onChange={ ( value ) =>
								setAttributes( { pastValue: value } )
							}
							min={ 1 }
							max={ 60 }
							step={ 1 }
							help={ sprintf(
								/* translators: 1: number, 2: unit (weeks, months, years) */
								__( 'Showing events from up to %1$d %2$s ago.', 'wp-gcal-events' ),
								pastValue,
								pastUnit
							) }
						/>
					) }
				</PanelBody>

			</InspectorControls>

			<div { ...blockProps }>
				<div ref={ previewRef }>
				<ServerSideRender
					block={ BLOCK_NAME }
					attributes={ previewAttributes }
					LoadingResponsePlaceholder={ () => (
						<div className="wp-gcal-events-ssr-loading">
							<Spinner />
							<p>{ __( 'Loading events…', 'wp-gcal-events' ) }</p>
						</div>
					) }
					EmptyResponsePlaceholder={ () => (
						<div className="wp-gcal-events-ssr-empty">
							<span
								className="dashicons dashicons-calendar-alt"
								aria-hidden="true"
							/>
							<p>
								{ __(
									'Configure the block settings in the sidebar to display events.',
									'wp-gcal-events'
								) }
							</p>
						</div>
					) }
				/>
				</div>
			</div>
		</Fragment>
	);
}