import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { defineConfig, defineProject } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';

const __dirname = dirname(fileURLToPath(import.meta.url));

// jsdom is imported lazily by the Node DOM fallback in src/response-handlers.ts. Left to Vite it is
// discovered mid-run, which re-optimizes the shared dep cache and reloads tests in the other projects.
const optimizeDeps = { exclude: [ 'jsdom' ] };

export default defineConfig({
	resolve: {
		alias: {
			'@src': resolve(__dirname, './src'),
			'@types': resolve(__dirname, './src/@types')
		}
	},
	optimizeDeps,
	test: {
		globals: false,
		pool: 'threads',
		fsModuleCache: true,
		// Use project-based configuration for different environments.
		projects: [
			defineProject({
				// Integration tests use node environment for better compatibility with fetch/AbortSignal
				optimizeDeps,
				test: {
					name: 'integration',
					environment: 'node',
					include: ['tests/{global-event-handler,abort-all,all-complete-event,network-integration,environment-specific,signal-controller-cleanup,request-options-optimization,mediatype-caching,hooks,response-handlers-error}.test.ts'],
					setupFiles: './tests/scripts/setup.ts'
				}
			}),
			defineProject({
				// Unit tests default to Node for faster startup and true native Fetch/AbortSignal behavior.
				// DOM-only suites opt in to jsdom via file-level directives.
				optimizeDeps,
				test: {
					name: 'unit',
					environment: 'node',
					include: ['tests/*.test.ts'],
					exclude: ['tests/{global-event-handler,abort-all,all-complete-event,network-integration,environment-specific,signal-controller-cleanup,request-options-optimization,mediatype-caching,hooks,response-handlers-error,response-handlers-browser}.test.ts'],
					setupFiles: './tests/scripts/setup.ts'
				}
			}),
			defineProject({
				// Browser tests run in real Chromium via Playwright.
				// These validate behavior that jsdom cannot reproduce faithfully,
				// specifically DOMPurify interacting with a real HTML parser.
				optimizeDeps,
				test: {
					name: 'browser',
					browser: {
						enabled: true,
						headless: true,
						screenshotFailures: false,
						provider: playwright(),
						instances: [{ browser: 'chromium' }],
					},
					include: ['tests/response-handlers-browser.test.ts']
				}
			})
		],
		coverage: {
			reporter: ['text', 'json', 'html', 'clover', 'lcov'],
			reportsDirectory: './tests/coverage',
			include: ['src/**/*.ts'],
			exclude: ['node_modules/', 'src/@types/'],
			clean: true
		}
	}
});
