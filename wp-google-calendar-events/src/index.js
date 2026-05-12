/**
 * Google Calendar Events Block — Editor Entry Point
 *
 * Registers the block type and imports editor-specific styles.
 */

import { registerBlockType } from '@wordpress/blocks';
import Edit from './edit';
import Save from './save';
import metadata from './block.json';

// Editor-only styles (loading spinner, placeholder states).
import './editor.scss';

registerBlockType( metadata.name, {
	...metadata,
	edit: Edit,
	save: Save,
} );