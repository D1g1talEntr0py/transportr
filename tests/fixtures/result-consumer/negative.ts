import { safe, Transportr } from '@d1g1tal/transportr';
import { DomTransportr, html } from '@d1g1tal/transportr/dom';
import { sse } from '@d1g1tal/transportr/stream';

type User = { id: number };

const api = new Transportr('https://api.example.com');

// @ts-expect-error unwrap was removed; use safe() instead
new Transportr({ unwrap: false });
// @ts-expect-error unwrap was removed; use safe() instead
api.configure({ unwrap: false });
// @ts-expect-error unwrap was removed from request options
void api.getJson('/missing', { unwrap: false });

// @ts-expect-error automatically decoded bodies are unknown and cannot be assigned to a payload type
const automatic: User = await api.get('/typed');
void automatic;

// @ts-expect-error request methods no longer accept a caller-selected payload type; use .json<User>()
void api.get<User>('/typed');
// @ts-expect-error request methods no longer accept a caller-selected payload type; use .json<User>()
void api.post<User>('/typed', { id: 1 });

const asserted = await api.get('/typed').json<User>();
// @ts-expect-error json<T>() resolves to T | undefined, so the payload must be narrowed first
const id: number = asserted.id;
void id;

// @ts-expect-error options are no longer accepted in place of the path
void api.get({ headers: { accept: 'text/plain' } });
// @ts-expect-error the body is the second argument of body methods; the path is required positionally
void api.post({ name: 'a' }, { headers: {} });
// @ts-expect-error options are no longer accepted in place of the path
void api.getJson({ timeout: 1000 });
// @ts-expect-error options are no longer accepted in place of the path
void api.getEventStream({ method: 'POST' });

const [ ok, result ] = await safe(api.getJson('/missing'));
if (!ok) {
	// @ts-expect-error ordinary Result errors do not expose HTTP status fields without isHttpError()
	void result.statusCode;
} else {
	// @ts-expect-error the success branch does not expose Error fields
	void result.message;
}

// @ts-expect-error a parser must be a function
void api.get('/parsed').as('json');

// @ts-expect-error unknown request options are rejected by the public API
api.get('/invalid-options', { unsupportedOption: true });

// @ts-expect-error DOM conveniences moved to DomTransportr in @d1g1tal/transportr/dom
void api.getHtml('/page');
// @ts-expect-error DOM conveniences moved to DomTransportr in @d1g1tal/transportr/dom
void api.getHtmlFragment('/fragment');
// @ts-expect-error DOM conveniences moved to DomTransportr in @d1g1tal/transportr/dom
void api.getXml('/feed.xml');
// @ts-expect-error DOM conveniences moved to DomTransportr in @d1g1tal/transportr/dom
void api.getScript('/app.js');
// @ts-expect-error DOM conveniences moved to DomTransportr in @d1g1tal/transportr/dom
void api.getStylesheet('/theme.css');
// @ts-expect-error DOM conveniences moved to DomTransportr in @d1g1tal/transportr/dom
void api.getImage('/logo.png');

const dom = new DomTransportr('https://api.example.com');
// @ts-expect-error a non-empty literal selector can miss, so the result may be null
const element: Element = await dom.getHtml('/page', {}, '#main');
void element;
// @ts-expect-error the selector overload requires a string selector
void dom.getHtml('/page', {}, 1);
// @ts-expect-error the execution seam is protected
void dom.getWith('/page', undefined, () => html());
// @ts-expect-error an unknown sanitization preset is rejected
void html('unsafe');
// @ts-expect-error stream parser options only accept a numeric record cap
void sse({ maxRecordBytes: '1mb' });
