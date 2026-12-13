#!/usr/bin/env node

const assert = require('assert');
const { OnPrintShopMasterOptions } = require('../dist/nodes/OnPrintShopMasterOptions/OnPrintShopMasterOptions.node.js');

const cases = [
	{
		resource: 'masterOption', operation: 'set', mode: 'masterOptionInputMode', json: 'masterOptionsJson', root: 'setMasterOption',
		values: [{ master_option_id: 1, title: 'A' }, { master_option_id: 2, title: 'B' }],
	},
	{
		resource: 'attribute', operation: 'set', mode: 'attributeInputMode', json: 'attributesJson', root: 'setMasterOptionAttributes',
		values: [{ master_option_id: 10, label: 'A' }, { master_option_id: 10, label: 'B' }],
	},
	{
		resource: 'attributePrice', operation: 'set', mode: 'attributePriceInputMode', json: 'attributePricesJson', root: 'setMasterOptionAttributePrice',
		values: [{ attr_id: 1, prices: [{ range_id: 2, price: 3 }] }, { attr_id: 4, prices: [] }],
		expected: [{ attr_id: 1, prices: [{ range_id: 2, price: 3 }] }, { attr_id: 4 }],
	},
	{
		resource: 'stock', operation: 'updateStock', mode: 'stockChangeInputMode', json: 'stockChangesJson', root: 'updateMasterOptionStock',
		values: [{ config_id: 1, stock_quantity: 5, change_type: 'C' }, { config_id: 2, stock_quantity: 3, change_type: 'D' }],
		expressionArray: true,
	},
	{
		resource: 'stock', operation: 'setSettings', mode: 'stockSettingsInputMode', json: 'stockSettingsJson', root: 'setMasterOptionStockSettings',
		values: [{ option_id: 1, allow_order_out_of_stock: 0, notify_quantity: 2 }, { option_id: 2, allow_order_out_of_stock: 1, notify_quantity: 4 }],
	},
];

async function verify(test) {
	const requests = [];
	const parameters = {
		resource: test.resource,
		operation: test.operation,
		[test.mode]: 'json',
		[test.json]: test.expressionArray ? test.values : JSON.stringify(test.values),
	};
	const context = {
		getInputData: () => [{ json: {} }],
		getCredentials: async () => ({
			baseUrl: 'https://example.invalid',
			tokenUrl: 'https://example.invalid/token',
			clientId: 'mock',
			clientSecret: 'mock',
		}),
		getNode: () => ({
			name: 'Batch verification',
			type: 'n8n-nodes-onprintshop.onPrintShopMasterOptions',
			typeVersion: 1,
			position: [0, 0],
			parameters: {},
		}),
		getNodeParameter: (name, _itemIndex, fallback) => (
			Object.prototype.hasOwnProperty.call(parameters, name) ? parameters[name] : fallback
		),
		continueOnFail: () => false,
		helpers: {
			httpRequest: async (options) => {
				if (options.url.endsWith('/token')) return { access_token: 'mock-token' };
				requests.push(options.body);
				const count = options.body.variables.inputs.length;
				return {
					data: {
						[test.root]: Array.from({ length: count }, (_, index) => ({
							index, result: true, message: 'mock', id: index + 1,
						})),
					},
				};
			},
		},
	};

	const output = await new OnPrintShopMasterOptions().execute.call(context);
	assert.strictEqual(requests.length, 1, `${test.root} request count`);
	assert.deepStrictEqual(requests[0].variables.inputs, test.expected || test.values, `${test.root} inputs`);
	assert.strictEqual(output[0].length, 2, `${test.root} output count`);
	console.log(`Verified ${test.root}: two JSON inputs preserved`);
}

Promise.all(cases.map(verify)).catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
