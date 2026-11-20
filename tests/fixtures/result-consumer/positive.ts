import { isHttpError, Transportr } from '@d1g1tal/transportr';
import type {
	DisposableAsyncIterable as PublicDisposableAsyncIterable,
	DisposableStylesheet,
	ElementAttributes,
	Json,
	Result as PublicResult,
	ServerSentEvent as PublicServerSentEvent,
	TransferStatus as PublicTransferStatus
} from '@d1g1tal/transportr';

type User = { id: number; name: string };
type StreamUser = { id: number; name: string };
type Result<T, E = Error> = [true, T] | [false, E];
type DisposableResponse<T> = Response & { json: () => Promise<T>; dispose: VoidFunction };
type DisposableAsyncIterable<T> = AsyncIterable<T> & { dispose: VoidFunction };
type ServerSentEvent = { event: string; data: string; id: string; retry: number | undefined };
type TransferStatus = { loaded: number; total: number | null; percentage: number | null };
type Equal<Left, Right> = (<Value>() => Value extends Left ? 1 : 2) extends (<Value>() => Value extends Right ? 1 : 2) ? true : false;
type Expect<T extends true> = T;

const api = new Transportr('https://api.example.com');
const defaultData = api.get<User>('/default');
const trueData = api.get<User>('/true', { unwrap: true });
const falseResult = api.get<User>('/false', { unwrap: false });
const dynamicFlag: boolean = Math.random() > 0.5;
const dynamicResult = api.get<User>('/dynamic', { unwrap: dynamicFlag });

type DefaultData = Expect<Equal<typeof defaultData, Promise<User | undefined>>>;
type TrueData = Expect<Equal<typeof trueData, Promise<User | undefined>>>;
type FalseResult = Expect<Equal<typeof falseResult, Promise<Result<User | undefined>>>>;
type DynamicResult = Expect<Equal<typeof dynamicResult, Promise<User | undefined | Result<User | undefined>>>>;
const exactPayloadTypes: [DefaultData, TrueData, FalseResult, DynamicResult] = [true, true, true, true];
void exactPayloadTypes;

const truePost = api.post<User>('/users', { name: 'a' }, { unwrap: true });
const trueJson = api.getJson('/json', { unwrap: true });
const trueRaw = api.request<User>('/raw-true', { unwrap: true });
const trueStream = api.getJsonStream<StreamUser>('/stream-true', { unwrap: true });
const dynamicStream = api.getJsonStream<StreamUser>('/stream-dynamic', { unwrap: dynamicFlag });
type LiteralTrueNarrowing = [
	Expect<Equal<typeof truePost, Promise<User | undefined>>>,
	Expect<Equal<typeof trueJson, Promise<Json | undefined>>>,
	Expect<Equal<Awaited<typeof trueRaw>['status'], number>>,
	Expect<Equal<typeof trueStream, Promise<DisposableAsyncIterable<StreamUser>>>>,
	Expect<Equal<typeof dynamicStream, Promise<DisposableAsyncIterable<StreamUser> | Result<DisposableAsyncIterable<StreamUser>>>>>
];
const literalTrueNarrowing: LiteralTrueNarrowing = [ true, true, true, true, true ];
void literalTrueNarrowing;

const narrowedFalse = async (): Promise<void> => {
	const [ok, value] = await falseResult;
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

const rawResponse = api.request<User>('/raw');
const rawResult = api.request<User>('/raw-result', { unwrap: false });
const stream = api.getJsonStream<StreamUser>('/stream');
const streamResult = api.getJsonStream<StreamUser>('/stream-result', { unwrap: false });
const eventStream = api.getEventStream('/events');
const progress: TransferStatus | null = null;
const progressHandler = (value: TransferStatus): void => { void value };
const progressOptions = { onDownloadProgress: progressHandler, onUploadProgress: progressHandler };
void progress;
void progressOptions;

type JsonStream = Expect<Equal<typeof stream, Promise<DisposableAsyncIterable<StreamUser>>>>;
type JsonStreamResult = Expect<Equal<typeof streamResult, Promise<Result<DisposableAsyncIterable<StreamUser>>>>>;
type EventStream = Expect<Equal<typeof eventStream, Promise<DisposableAsyncIterable<ServerSentEvent>>>>;
const exactResourceTypes: [JsonStream, JsonStreamResult, EventStream] = [true, true, true];
void exactResourceTypes;

const assertMethodParity = async (): Promise<void> => {
	const response = await rawResponse;
	const status: number = response.status;
	const user: User = await response.json();
	response.dispose();
	void status;
	void user;

	const [rawOk, rawValue] = await rawResult;
	if (rawOk) {
		const rawStatus: number = rawValue.status;
		const rawUser: User = await rawValue.json();
		rawValue.dispose();
		void rawStatus;
		void rawUser;
	}

	const defaultStream = await stream;
	for await (const record of defaultStream) {
		const user: StreamUser = record;
		void user;
	}
	defaultStream.dispose();

	const [streamOk, streamValue] = await streamResult;
	if (streamOk) {
		for await (const record of streamValue) {
			const user: StreamUser = record;
			void user;
		}
		streamValue.dispose();
	}
	eventStream.then(streamValue => streamValue.dispose());
};

void narrowedFalse;
void assertMethodParity;

type PublicTypes = [
	Expect<Equal<PublicResult<User>, Result<User>>>,
	Expect<Equal<PublicDisposableAsyncIterable<User>, DisposableAsyncIterable<User>>>,
	Expect<Equal<PublicServerSentEvent, ServerSentEvent>>,
	Expect<Equal<PublicTransferStatus, TransferStatus>>,
	Expect<Equal<typeof stylesheet, Promise<DisposableStylesheet | undefined>>>
];
const publicTypes: PublicTypes = [ true, true, true, true, true ];
void publicTypes;
const elementAttributes: ElementAttributes = { nonce: 'n', integrity: 'sha256-x', crossOrigin: 'anonymous', referrerPolicy: 'no-referrer' };
const stylesheet = api.getStylesheet('/theme.css', { elementAttributes });
stylesheet.then(link => link?.dispose());
