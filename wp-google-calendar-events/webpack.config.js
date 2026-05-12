/**
 * Custom Webpack configuration for the Google Calendar Events Block.
 *
 * Extends the default @wordpress/scripts webpack config to add a second
 * entry point for the frontend view script.
 *
 * Entry points:
 *   index    → build/index.js    (editor script)
 *              build/index.css   (editor-only styles, from editor.scss)
 *   frontend → build/frontend.js (view script, enqueued when block is on page)
 *              build/frontend.css (block styles loaded on both editor & frontend)
 */

const defaultConfig = require( '@wordpress/scripts/config/webpack.config' );
const path          = require( 'path' );

module.exports = {
	...defaultConfig,

	entry: {
		// Editor script (registers block type in Gutenberg).
		index: path.resolve( __dirname, 'src/index.js' ),

		// Frontend view script + main block styles.
		// The imported style.scss is extracted to build/frontend.css by
		// MiniCssExtractPlugin and referenced in block.json "style".
		frontend: path.resolve( __dirname, 'src/frontend.js' ),
	},
};