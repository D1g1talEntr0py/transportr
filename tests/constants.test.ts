import { describe, expect, it } from 'vitest';
import { MediaType } from '@d1g1tal/media-type';
import { defaultMediaType } from '../src/constants.js';
import { defaultContentTypeHeader } from '../src/internal-constants.js';

describe('constants', () => {
	it('exposes the default media type as a MediaType matching the core default header', () => {
		expect(defaultMediaType).toBeInstanceOf(MediaType);
		expect(defaultMediaType.essence).toBe('application/json');
		expect(defaultMediaType.toString()).toBe(defaultContentTypeHeader);
	});
});
