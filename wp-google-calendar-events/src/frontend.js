/**
 * Google Calendar Events Block — Frontend View Script
 *
 * Thin bootstrap for the published page. The actual rendering lives in
 * block-renderer.js, which is shared with the editor preview (edit.js) so
 * both contexts produce identical markup.
 *
 * This file's only jobs are to bundle the frontend stylesheet and to
 * initialise every block on the page once the DOM is ready.
 */

// Import the block's main stylesheet so webpack bundles it into style-frontend.css.
import './style.scss';
import { initAllBlocks } from './block-renderer';

if ( document.readyState === 'loading' ) {
	document.addEventListener( 'DOMContentLoaded', initAllBlocks );
} else {
	initAllBlocks();
}
