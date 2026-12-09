import { z } from 'zod';
import identitySchemaDocument from '../../../../internal/admind/persona-schema/identity.schema.json';
import soulSchemaDocument from '../../../../internal/admind/persona-schema/soul.schema.json';
import userSchemaDocument from '../../../../internal/admind/persona-schema/user.schema.json';

type SchemaDocument = Record<string, unknown>;

function isSchemaDocument(value: unknown): value is SchemaDocument {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function withoutDefaults(schema: SchemaDocument): SchemaDocument {
	const { default: _default, properties, ...rest } = schema;
	if (!isSchemaDocument(properties)) return rest;
	const fields = Object.entries(properties).map(([name, field]) => [name, isSchemaDocument(field) ? withoutDefaults(field) : field]);
	return { ...rest, properties: Object.fromEntries(fields) };
}

function documentSchemaOf(document: SchemaDocument): z.ZodType {
	const { $schema: _dialect, $id: _identifier, title: _title, ...schema } = withoutDefaults(document);
	return z.fromJSONSchema(schema);
}

function requiredFieldsOf(document: SchemaDocument): string[] {
	const { required } = document;
	return Array.isArray(required) ? required.filter((name): name is string => typeof name === 'string') : [];
}

function clearFieldOf(clearableFields: string[]): SchemaDocument {
	return {
		type: 'array',
		uniqueItems: true,
		items: { type: 'string', enum: clearableFields },
		description: 'Fields to remove, so the document no longer says anything about them. A field named here is not also given a value in the same call.'
	};
}

function changeSchemaOf(document: SchemaDocument, extraFields: SchemaDocument = {}): z.ZodType {
	const { properties } = withoutDefaults(document);
	if (!isSchemaDocument(properties)) throw new Error('a persona schema has no properties');
	const { schemaVersion: _schemaVersion, ...fields } = properties;
	const required = requiredFieldsOf(document);
	const clearableFields = Object.keys(fields).filter((name) => !required.includes(name));
	const changeDocument: SchemaDocument = {
		type: 'object',
		additionalProperties: false,
		properties: { ...fields, ...extraFields, clear: clearFieldOf(clearableFields) }
	};
	return z.fromJSONSchema(changeDocument);
}

export const personaIdentitySchema = documentSchemaOf(identitySchemaDocument);
export const personaIdentityChangeSchema = changeSchemaOf(identitySchemaDocument);
export const personaProfileSchema = documentSchemaOf(userSchemaDocument);
export const personaProfileChangeSchema = changeSchemaOf(userSchemaDocument);

const soulChangeReason = { type: 'string', maxLength: 200, description: 'Why the principles change, in one sentence. It is kept with the revision in the history.' };

export const personaSoulSchema = documentSchemaOf(soulSchemaDocument);
export const personaSoulChangeSchema = changeSchemaOf(soulSchemaDocument, { reason: soulChangeReason });
