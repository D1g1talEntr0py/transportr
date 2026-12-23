import { isHttpError, safe, Transportr } from '@d1g1tal/transportr';
import type {
	DisposableAsyncIterable as PublicDisposableAsyncIterable,
	DisposableResponse as PublicDisposableResponse,
	DisposableStylesheet,
	ElementAttributes,
	Json,
	ResponseHandler,
	ResponsePromise,
	Result as PublicResult,
	ServerSentEvent as PublicServerSentEvent,
	TransferStatus as PublicTransferStatus
} from '@d1g1tal/transportr';
import { DomTransportr, fragment as fragmentParser, html, image as imageParser, script as scriptParser, stylesheet as stylesheetParser, xml as xmlParser } from '@d1g1tal/transportr/dom';
import type { SanitizationPolicy } from '@d1g1tal/transportr/dom';
import { ndjson, sse } from '@d1g1tal/transportr/stream';

type User = { id: number; name: string };
type StreamUser = { id: number; name: string };
type Result<T, E = Error> = [true, T] | [false, E];
type DisposableAsyncIterable<T> = AsyncIterable<T> & { dispose: VoidFunction };
type ServerSentEvent = { event: string; data: string; id: string; retry: number | undefined };
type TransferStatus = { loaded: number; total: number | null; percentage: number | null };
type Equal<Left, Right> = (<Value>() => Value extends Left ? 1 : 2) extends (<Value>() => Value extends Right ? 1 : 2) ? true : false;
type Expect<T extends true> = T;

const api = new Transportr('https://api.example.com');
const dom = new DomTransportr('https://api.example.com');

// Published /dom declarations must preserve the root class's nominal identity.
const coreFromDom: Transportr = dom;
void coreFromDom;

// Automatic content-type decoding is typed `unknown`; decoders select and type the body.
const automatic = api.get('/default');
const created = api.post('/users', { name: 'a' });
const asserted = api.get('/user').json<User>();
const defaultJson = api.get('/json').json();
const text = api.put('/text', 'body').text();
const blob = api.patch('/blob', { name: 'b' }).blob();
const buffer = api.delete('/buffer').arrayBuffer();
const bodyStream = api.get('/stream').stream();
const parseUser: ResponseHandler<User> = async (response) => await response.json() as User;
const parsed = api.get('/parsed').as(parseUser);
const inlineParsed = api.get('/status').as(async (response) => response.status);

type ResponsePromiseTypes = [
	Expect<Equal<typeof automatic, ResponsePromise>>,
	Expect<Equal<typeof created, ResponsePromise>>,
	Expect<Equal<Awaited<typeof automatic>, unknown>>,
	Expect<Equal<typeof asserted, Promise<User | undefined>>>,
	Expect<Equal<typeof defaultJson, Promise<Json | undefined>>>,
	Expect<Equal<typeof text, Promise<string>>>,
	Expect<Equal<typeof blob, Promise<Blob>>>,
	Expect<Equal<typeof buffer, Promise<ArrayBuffer>>>,
	Expect<Equal<typeof bodyStream, Promise<ReadableStream<Uint8Array> | null>>>,
	Expect<Equal<typeof parsed, Promise<User>>>,
	Expect<Equal<typeof inlineParsed, Promise<number>>>
];
const responsePromiseTypes: ResponsePromiseTypes = [ true, true, true, true, true, true, true, true, true, true, true ];
void responsePromiseTypes;

// Typed rejection handlers keep compiling, as with Promise#catch.
const recovered = automatic.catch((error: Error) => error.message);
void recovered;

const json = api.getJson('/json');
const typedJson = api.getJson<User>('/user');
const plainText = api.getText('/text');
const xml = dom.getXml('/feed.xml');
const script = dom.getScript('/app.js');
const image = dom.getImage('/logo.png');
const blobData = api.getBlob('/file');
const bufferData = api.getBuffer('/bytes');
const readable = api.getStream('/raw-stream');
const headResult = api.head('/resource');
const allowed = api.options('/resource');
const rawResponse = api.request<User>('/raw');

type ConvenienceTypes = [
	Expect<Equal<typeof json, Promise<Json | undefined>>>,
	Expect<Equal<typeof typedJson, Promise<User | undefined>>>,
	Expect<Equal<typeof plainText, Promise<string>>>,
	Expect<Equal<typeof xml, Promise<Document>>>,
	Expect<Equal<typeof script, Promise<void>>>,
	Expect<Equal<typeof image, Promise<HTMLImageElement>>>,
	Expect<Equal<typeof blobData, Promise<Blob>>>,
	Expect<Equal<typeof bufferData, Promise<ArrayBuffer>>>,
	Expect<Equal<typeof readable, Promise<ReadableStream<Uint8Array> | null>>>,
	Expect<Equal<typeof headResult, Promise<unknown>>>,
	Expect<Equal<typeof allowed, Promise<string[] | undefined>>>,
	Expect<Equal<typeof rawResponse, Promise<PublicDisposableResponse<User>>>>
];
const convenienceTypes: ConvenienceTypes = [ true, true, true, true, true, true, true, true, true, true, true, true ];
void convenienceTypes;

// getHtml/getHtmlFragment: the selector overload narrows the result.
const dynamicSelector: string = Math.random() > 0.5 ? '#main' : '';
const htmlDocument = dom.getHtml('/page');
const htmlElement = dom.getHtml('/page', {}, '#main');
const htmlEmptySelector = dom.getHtml('/page', undefined, '');
const htmlDynamic = dom.getHtml('/page', {}, dynamicSelector);
const fragment = dom.getHtmlFragment('/fragment');
const fragmentElement = dom.getHtmlFragment('/fragment', {}, '.item');
const fragmentEmptySelector = dom.getHtmlFragment('/fragment', {}, '');
const fragmentDynamic = dom.getHtmlFragment('/fragment', undefined, dynamicSelector);

type HtmlTypes = [
	Expect<Equal<typeof htmlDocument, Promise<Document>>>,
	Expect<Equal<typeof htmlElement, Promise<Element | null>>>,
	Expect<Equal<typeof htmlEmptySelector, Promise<Document>>>,
	Expect<Equal<typeof htmlDynamic, Promise<Document | Element | null>>>,
	Expect<Equal<typeof fragment, Promise<DocumentFragment>>>,
	Expect<Equal<typeof fragmentElement, Promise<Element | null>>>,
	Expect<Equal<typeof fragmentEmptySelector, Promise<DocumentFragment>>>,
	Expect<Equal<typeof fragmentDynamic, Promise<DocumentFragment | Element | null>>>
];
const htmlTypes: HtmlTypes = [ true, true, true, true, true, true, true, true ];
void htmlTypes;

// Explicit /dom and /stream parsers work with .as() on any instance and type the result.
const policy: SanitizationPolicy = { allowStyles: true };
const parsedHtml = api.get('/page').as(html());
const parsedFragment = api.get('/fragment').as(fragmentParser('bypass'));
const parsedXml = api.get('/feed.xml').as(xmlParser(policy));
const parsedScript = api.get('/app.js').as(scriptParser());
const parsedStylesheet = api.get('/theme.css').as(stylesheetParser());
const parsedImage = api.get('/logo.png').as(imageParser());
const parsedEvents = api.get('/events').as(sse());
const parsedRecords = api.get('/records').as(ndjson<StreamUser>({ maxRecordBytes: 1024 }));

type ParserTypes = [
	Expect<Equal<typeof parsedHtml, Promise<Document>>>,
	Expect<Equal<typeof parsedFragment, Promise<DocumentFragment>>>,
	Expect<Equal<typeof parsedXml, Promise<Document>>>,
	Expect<Equal<typeof parsedScript, Promise<void>>>,
	Expect<Equal<typeof parsedStylesheet, Promise<DisposableStylesheet>>>,
	Expect<Equal<typeof parsedImage, Promise<HTMLImageElement>>>,
	Expect<Equal<typeof parsedEvents, Promise<AsyncIterable<PublicServerSentEvent>>>>,
	Expect<Equal<typeof parsedRecords, Promise<AsyncIterable<StreamUser>>>>
];
const parserTypes: ParserTypes = [ true, true, true, true, true, true, true, true ];
void parserTypes;

// DomTransportr inherits the core API and statics.
const domJson = dom.getJson<User>('/user');
const domEvents = dom.getEventStream('/events');
DomTransportr.abortAll();
type DomInheritedTypes = [
	Expect<Equal<typeof domJson, Promise<User | undefined>>>,
	Expect<Equal<typeof domEvents, Promise<PublicDisposableAsyncIterable<PublicServerSentEvent>>>>
];
const domInheritedTypes: DomInheritedTypes = [ true, true ];
void domInheritedTypes;

// safe() settles any request or decoder into a Result.
const safeAutomatic = safe(api.get('/default'));
const safeUser = safe(api.get('/user').json<User>());
const safeStream = safe(api.getJsonStream<StreamUser>('/stream-result'));
const safeRaw = safe(api.request<User>('/raw-result'));

type SafeTypes = [
	Expect<Equal<typeof safeAutomatic, Promise<PublicResult<unknown>>>>,
	Expect<Equal<typeof safeUser, Promise<Result<User | undefined>>>>,
	Expect<Equal<typeof safeStream, Promise<Result<DisposableAsyncIterable<StreamUser>>>>>,
	Expect<Equal<typeof safeRaw, Promise<Result<PublicDisposableResponse<User>>>>>
];
const safeTypes: SafeTypes = [ true, true, true, true ];
void safeTypes;

const narrowedSafe = async (): Promise<void> => {
	const [ ok, value ] = await safeUser;
	if (ok) {
		const data: User | undefined = value;
		void data;
	} else {
		const error: Error = value;
		void error;
		if (isHttpError(error)) {
			const statusCode: number = error.statusCode;
			void statusCode;
		}
	}
};

// Transportr.all/race accept chained results.
const combined = Transportr.all([ api.get('/user').json<User>(), api.getText('/text'), api.get('/default') ]);
const raced = Transportr.race([ (signal) => api.get('/a', { signal }).text(), (signal) => api.getText('/b', { signal }) ]);
type CombinatorTypes = [
	Expect<Equal<typeof combined, Promise<[User | undefined, string, unknown]>>>,
	Expect<Equal<typeof raced, Promise<string>>>
];
const combinatorTypes: CombinatorTypes = [ true, true ];
void combinatorTypes;

const stream = api.getJsonStream<StreamUser>('/stream');
const eventStream = api.getEventStream('/events');
const progress: TransferStatus | null = null;
const progressHandler = (value: TransferStatus): void => { void value };
const progressOptions = { onDownloadProgress: progressHandler, onUploadProgress: progressHandler };
void progress;
void progressOptions;

type StreamTypes = [
	Expect<Equal<typeof stream, Promise<DisposableAsyncIterable<StreamUser>>>>,
	Expect<Equal<typeof eventStream, Promise<DisposableAsyncIterable<ServerSentEvent>>>>
];
const streamTypes: StreamTypes = [ true, true ];
void streamTypes;

const assertMethodParity = async (): Promise<void> => {
	const response = await rawResponse;
	const status: number = response.status;
	const user: User = await response.json();
	response.dispose();
	void status;
	void user;

	const [ rawOk, rawValue ] = await safeRaw;
	if (rawOk) {
		const rawStatus: number = rawValue.status;
		const rawUser: User = await rawValue.json();
		rawValue.dispose();
		void rawStatus;
		void rawUser;
	}

	const defaultStream = await stream;
	for await (const record of defaultStream) {
		const streamUser: StreamUser = record;
		void streamUser;
	}
	defaultStream.dispose();

	const [ streamOk, streamValue ] = await safeStream;
	if (streamOk) {
		for await (const record of streamValue) {
			const streamUser: StreamUser = record;
			void streamUser;
		}
		streamValue.dispose();
	}
	eventStream.then(events => events.dispose());
};

void narrowedSafe;
void assertMethodParity;

type PublicTypes = [
	Expect<Equal<PublicResult<User>, Result<User>>>,
	Expect<Equal<PublicDisposableAsyncIterable<User>, DisposableAsyncIterable<User>>>,
	Expect<Equal<PublicServerSentEvent, ServerSentEvent>>,
	Expect<Equal<PublicTransferStatus, TransferStatus>>,
	Expect<Equal<typeof stylesheet, Promise<DisposableStylesheet>>>
];
const publicTypes: PublicTypes = [ true, true, true, true, true ];
void publicTypes;
const elementAttributes: ElementAttributes = { nonce: 'n', integrity: 'sha256-x', crossOrigin: 'anonymous', referrerPolicy: 'no-referrer' };
const stylesheet = dom.getStylesheet('/theme.css', { elementAttributes });
stylesheet.then(link => link.dispose());
