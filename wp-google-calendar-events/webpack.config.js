const defaultConfig = require( '@wordpress/scripts/config/webpack.config' );
const path = require( 'path' );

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