import oauthClient from '../../../../internal/externalplugin/oauth-client.json';

export type ClientMetadataDocument = {
	client_id: string;
	client_name: string;
	client_uri: string;
	redirect_uris: string[];
	grant_types: string[];
	response_types: string[];
	token_endpoint_auth_method: 'none';
};

export const clientMetadataDocumentPath = oauthClient.clientMetadataDocumentPath;

export function clientMetadataDocumentAt(origin: string): ClientMetadataDocument {
	return {
		client_id: origin + oauthClient.clientMetadataDocumentPath,
		client_name: oauthClient.clientName,
		client_uri: origin,
		redirect_uris: [origin + oauthClient.redirectPath],
		grant_types: oauthClient.grantTypes,
		response_types: oauthClient.responseTypes,
		token_endpoint_auth_method: 'none'
	};
}
