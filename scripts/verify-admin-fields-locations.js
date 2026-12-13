#!/usr/bin/env node

const assert = require('assert');
const { OnPrintShopStoreAdmin } = require('../dist/nodes/OnPrintShopStoreAdmin/OnPrintShopStoreAdmin.node.js');

function context(parameters, responseRoot, responseValue) {
	const requests = [];
	return {
		requests,
		value: {
			getInputData: () => [{ json: { source: 'preserved' } }],
			getCredentials: async () => ({
				baseUrl: 'https://example.invalid', tokenUrl: 'https://example.invalid/token',
				clientId: 'mock', clientSecret: 'mock',
			}),
			getNode: () => ({ name: 'Contract verification', type: 'n8n-nodes-onprintshop.onPrintShopStoreAdmin', typeVersion: 1, position: [0, 0], parameters: {} }),
			getNodeParameter: (name, _index, fallback) => Object.prototype.hasOwnProperty.call(parameters, name) ? parameters[name] : fallback,
			continueOnFail: () => false,
			helpers: { httpRequest: async (options) => {
				if (options.url.endsWith('/token')) return { access_token: 'mock-token' };
				requests.push(options.body);
				return { data: { [responseRoot]: responseValue } };
			} },
		},
	};
}

async function run() {
	const description = new OnPrintShopStoreAdmin().description;
	const resources = description.properties.find((property) => property.name === 'resource').options.map((option) => option.value);
	assert(resources.includes('adminExtraField'));
	assert(resources.includes('storeLocation'));
	for (const name of ['adminExtraField_inputs', 'adminExtraField_inputsJson', 'storeLocation_inputs', 'storeLocation_inputsJson']) {
		assert(description.properties.some((property) => property.name === name), `missing UI property ${name}`);
	}

	const adminForm = context({
		resource: 'adminExtraField', operation: 'set', adminExtraField_inputMode: 'form',
		adminExtraField_inputs: { item: [{
			admin_extra_field_id: 0, field_type: 'select', available_to: '3,4', title: 'Migration ID',
			validation_type: 2, status: 1,
			attributes: { attribute: [{ attribute_id: 0, label: 'Primary', default_attribute: 1 }] },
		}] },
	}, 'setAdminExtraField', [{ index: 0, result: true, message: 'ok', id: 1 }]);
	await new OnPrintShopStoreAdmin().execute.call(adminForm.value);
	assert.deepStrictEqual(adminForm.requests[0].variables.inputs[0].attributes, [{ attribute_id: 0, label: 'Primary', default_attribute: 1 }]);

	const locationJsonInputs = [
		{ store_location_id: 1, location_name: 'One' },
		{ store_location_id: 2, location_name: 'Two', admin_extra_fields: [{ field_key: 'region', field_value: 'west' }] },
	];
	const locationJson = context({
		resource: 'storeLocation', operation: 'set', storeLocation_inputMode: 'json',
		storeLocation_inputsJson: locationJsonInputs,
	}, 'setStoreLocation', locationJsonInputs.map((_, index) => ({ index, result: true, message: 'ok', id: index + 1 })));
	const locationOutput = await new OnPrintShopStoreAdmin().execute.call(locationJson.value);
	assert.deepStrictEqual(locationJson.requests[0].variables.inputs, locationJsonInputs);
	assert.strictEqual(locationOutput[0].length, 2);

	const locationQuery = context({
		resource: 'storeLocation', operation: 'getMany', storeLocation_id: 4, storeLocation_code: 'WEST',
		storeLocation_status: '1', storeLocation_limit: 25, storeLocation_offset: 5,
	}, 'getStoreLocations', { storeLocations: [], totalStoreLocations: 0, currentCount: 0 });
	await new OnPrintShopStoreAdmin().execute.call(locationQuery.value);
	assert.deepStrictEqual(locationQuery.requests[0].variables, {
		store_location_id: 4, location_id_code: 'WEST', status: '1', limit: 25, offset: 5,
	});

	console.log('Verified Admin Extra Fields and Store Locations UI, form normalization, JSON batches, and query filters');
}

run().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
