/**
 * Google Calendar Events Block — Editor Component
 *
 * Renders the block inspector controls (sidebar settings panels) and a
 * live server-side preview of the block output via ServerSideRender.
 * A debounce prevents API calls on every keystroke.
 */

import { __ } from '@wordpress/i18n';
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
import { Fragment, useState, useEffect, useCallback } from '@wordpress/element';
import { useDebounce } from '@wordpress/compose';

const BLOCK_NAME = 'wp-gcal-events/calendar-events';

// ---------------------------------------------------------------------------
// Main Edit Component
// ---------------------------------------------------------------------------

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
		eventsPerPage,
		showPastEvents,
		layoutStyle,
		dateFormat,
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

	// ---------------------------------------------------------------------------
	// Render
	// ---------------------------------------------------------------------------

	return (
		<Fragment>
			{/* ----------------------------------------------------------------
			    Inspector Controls (sidebar panels)
			---------------------------------------------------------------- */}
			<InspectorControls>

				{/* ── Panel 1: Calendar Source ── */}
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

				{/* ── Panel 2: Event Filtering ── */}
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

				{/* ── Panel 3: Visible Fields ── */}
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
						label={ __( 'Show description', 'wp-gcal-events' ) }
						checked={ showDescription }
						onChange={ ( value ) =>
							setAttributes( { showDescription: value } )
						}
					/>
				</PanelBody>

				{/* ── Panel 4: Layout & Pagination ── */}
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

					<SelectControl
						label={ __( 'Date format', 'wp-gcal-events' ) }
						value={ dateFormat }
						options={ [
							{ label: 'October 15, 2024',  value: 'F j, Y' },
							{ label: 'Oct 15, 2024',      value: 'M j, Y' },
							{ label: '10/15/2024',         value: 'm/d/Y'  },
							{ label: '15/10/2024',         value: 'd/m/Y'  },
							{ label: '2024-10-15',         value: 'Y-m-d'  },
							{ label: '15 October 2024',   value: 'j F Y'  },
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

					<ToggleControl
						label={ __( 'Show past events', 'wp-gcal-events' ) }
						checked={ showPastEvents }
						onChange={ ( value ) =>
							setAttributes( { showPastEvents: value } )
						}
						help={ __(
							'When enabled, events whose start time is before today are also included.',
							'wp-gcal-events'
						) }
					/>
				</PanelBody>

			</InspectorControls>

			{/* ----------------------------------------------------------------
			    Block Preview Area (centre canvas)
			---------------------------------------------------------------- */}
			<div { ...blockProps }>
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
		</Fragment>
	);
}