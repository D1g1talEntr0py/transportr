import { Transportr } from '@d1g1tal/transportr';

const api = new Transportr('https://api.example.com');

// @ts-expect-error unwrap is request-scoped and cannot configure an instance default
new Transportr({ unwrap: false });
// @ts-expect-error unwrap is request-scoped and cannot be configured on an instance
api.configure({ unwrap: false });

const result = await api.getJson('/missing', { unwrap: false });
if (!result[0]) {
	// @ts-expect-error ordinary Result errors do not expose HTTP status fields
	result[1].statusCode;
}

const typedResult = await api.get<{ id: number }>('/typed', { unwrap: false });
if (typedResult[0]) {
	const id: number = typedResult[1]?.id ?? 0;
	void id;
} else {
	// @ts-expect-error an error branch does not expose the successful payload
	typedResult[1].id;
}

// @ts-expect-error a typed response cannot be assigned to an unrelated payload type
const wrongPayload: number = await api.get<{ id: number }>('/typed');
void wrongPayload;

// @ts-expect-error unknown request options are rejected by the public API
api.get('/invalid-options', { unsupportedOption: true });
