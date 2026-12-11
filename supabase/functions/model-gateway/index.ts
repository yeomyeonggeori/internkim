import { callingAgent } from '../_shared/agent-caller.ts';
import { askedObject, refuse, serveRefusals } from '../_shared/http.ts';
import { keptModelKeyReport } from '../_shared/model-key-report.ts';
import { asksWhoPays, webPathOfModelCall } from '../_shared/model-gateway-route.ts';

const headersCarriedToTheWeb = ['authorization', 'content-type', 'x-internkim-requester-email', 'anthropic-version', 'anthropic-beta'];

Deno.serve(
	serveRefusals(async (request) => {
		const pathname = new URL(request.url).pathname;
		if (asksWhoPays(request.method, pathname)) return answeredModelKeyReport(request);
		const webPath = webPathOfModelCall(request.method, pathname);
		if (!webPath) refuse(404, 'the model gateway answers chat completions, decisions, the model list and who pays');
		const appURL = (Deno.env.get('INTERNKIM_APP_URL') ?? '').replace(/\/+$/, '');
		if (!appURL) refuse(503, 'this deployment names no INTERNKIM_APP_URL, so the model gateway reaches no web app');

		const answered = await fetch(appURL + webPath, {
			method: request.method,
			headers: carriedHeadersOf(request),
			body: request.method === 'GET' ? undefined : await request.arrayBuffer()
		});
		const contentType = answered.headers.get('content-type') ?? 'application/json';
		return new Response(answered.body, { status: answered.status, headers: { 'Content-Type': contentType } });
	})
);

async function answeredModelKeyReport(request: Request): Promise<Response> {
	const { client, companyID, computer } = await callingAgent(request);
	return keptModelKeyReport(client, companyID, computer, await askedObject(request));
}

function carriedHeadersOf(request: Request): Headers {
	const carried = new Headers();
	for (const name of headersCarriedToTheWeb) {
		const value = request.headers.get(name);
		if (value) carried.set(name, value);
	}
	return carried;
}
