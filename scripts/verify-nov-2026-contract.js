#!/usr/bin/env node

const assert = require('assert');
const { OnPrintShopOrders } = require('../dist/nodes/OnPrintShopOrders/OnPrintShopOrders.node.js');
const { OnPrintShopProducts } = require('../dist/nodes/OnPrintShopProducts/OnPrintShopProducts.node.js');
const { OnPrintShopProductBuilder } = require('../dist/nodes/OnPrintShopProductBuilder/OnPrintShopProductBuilder.node.js');
const { OnPrintShopStoreAdmin } = require('../dist/nodes/OnPrintShopStoreAdmin/OnPrintShopStoreAdmin.node.js');

function createContext(parameters, responder, nodeType) {
	const graphqlRequests = [];
	return {
		graphqlRequests,
		context: {
			getInputData: () => [{ json: {} }],
			getCredentials: async () => ({
				baseUrl: 'https://example.invalid',
				tokenUrl: 'https://example.invalid/token',
				clientId: 'mock-client',
				clientSecret: 'mock-secret',
			}),
			getNode: () => ({
				name: 'Nov 2026 GraphQL contract regression',
				type: nodeType,
				typeVersion: 10,
				position: [0, 0],
				parameters,
			}),
			getNodeParameter: (name, _itemIndex, fallback) => (
				Object.prototype.hasOwnProperty.call(parameters, name) ? parameters[name] : fallback
			),
			continueOnFail: () => false,
			helpers: {
				httpRequest: async (options) => {
					if (options.url.endsWith('/token')) return { access_token: 'mock-token' };
					graphqlRequests.push(options.body);
					return responder(options.body, graphqlRequests.length);
				},
				returnJsonArray: (values) => values.map((json) => ({ json })),
			},
		},
	};
}

function property(node, name, resource, operation) {
	return node.description.properties.find((entry) => {
		if (entry.name !== name) return false;
		const show = entry.displayOptions?.show || {};
		return (!show.resource || show.resource.includes(resource))
			&& (!show.operation || show.operation.includes(operation));
	});
}

function verifyUiContract() {
	const orders = new OnPrintShopOrders();
	const products = new OnPrintShopProducts();
	const builder = new OnPrintShopProductBuilder();
	const storeAdmin = new OnPrintShopStoreAdmin();

	// 1. Modify Order Product promoted out of (Beta)
	const mutOp = property(orders, 'operation', 'mutation', undefined);
	const modOp = mutOp.options.find((o) => o.value === 'modifyOrderProduct');
	assert(modOp, 'modifyOrderProduct operation missing on OnPrintShopOrders');
	assert.strictEqual(modOp.name, 'Modify Order Product');

	// 2. Default field lists exclude all Nov 2026+ fields (Live-safe)
	const novOrderFields = ['shipping_gross_amount', 'shipping_discount_amount', 'item_discount_amount', 'discount_values'];
	for (const fname of ['orderFields', 'orderFieldsGetAll']) {
		const op = fname === 'orderFields' ? 'get' : 'getAll';
		const p = property(orders, fname, 'order', op);
		const vals = p.options.map((o) => o.value);
		for (const f of novOrderFields) {
			assert(vals.includes(f), `${fname} missing option ${f}`);
			assert(!p.default.includes(f), `${fname}.default must NOT include Nov 2026+ field ${f}`);
		}
	}

	for (const cname of ['orderCouponsFieldsGet', 'orderCouponsFieldsGetAll']) {
		const op = cname === 'orderCouponsFieldsGet' ? 'get' : 'getAll';
		const p = property(orders, cname, 'order', op);
		assert(p, `Missing ${cname}`);
		assert.deepStrictEqual(p.default, []);
		assert.deepStrictEqual(
			p.options.map((o) => o.value),
			['auto_applied', 'coupon_amount', 'coupon_code', 'coupon_id', 'coupon_type', 'product_discount', 'sequence', 'shipping_discount'],
		);
	}

	// 3. No duplicate products_name options and OrderProduct discount fields only on order-product selectors
	for (const [node, res, op, fname] of [
		[orders, 'order', 'get', 'productFieldsGet'],
		[orders, 'order', 'getAll', 'productFieldsGetAll'],
		[orders, 'orderDetails', 'getAll', 'productFieldsOrderDetails'],
	]) {
		const p = property(node, fname, res, op);
		const vals = p.options.map((o) => o.value);
		assert.strictEqual(vals.filter((v) => v === 'products_name').length, 1, `Duplicate products_name in ${fname}`);
		for (const f of ['products_item_discount', 'products_item_discount_override', 'products_item_discount_text']) {
			assert(vals.includes(f), `${fname} missing ${f}`);
			assert(!p.default.includes(f), `${fname}.default must NOT include ${f}`);
		}
	}

	for (const [node, res, op, fname] of [
		[products, 'product', 'getDetailed', 'productFieldsDetailed'],
		[products, 'product', 'getManyDetailed', 'productFieldsManyDetailed'],
		[products, 'product', 'getDetailed', 'productAdditionalOptionsFields'],
		[products, 'product', 'getMasterOptions', 'masterOptionsFields'],
		[products, 'product', 'getManyMasterOptions', 'masterOptionsFieldsMany'],
	]) {
		const p = property(node, fname, res, op);
		const vals = p.options.map((o) => o.value);
		assert(vals.includes('external_lock'), `${fname} missing external_lock`);
		assert(!p.default.includes('external_lock'), `${fname}.default must NOT include external_lock`);
		assert(!vals.includes('products_item_discount'), `${fname} should not expose products_item_discount`);
	}

	assert(property(builder, 'productAdditionalOption_includeExternalLock', 'productAdditionalOption', 'getMany').default === false);
	assert(property(storeAdmin, 'storeLocation_includeStructuredAddress', 'storeLocation', 'getMany').default === false);
}

async function verifyLiveSafeDefaultsVsOptIn() {
	// Order.get default omits Nov 2026+ fields
	const defaultOrderFix = createContext(
		{
			resource: 'order',
			operation: 'get',
			orderId: '100',
			orderFields: ['orders_id', 'shipping_amount', 'coupon_amount'],
			customerFieldsGet: [],
			productFieldsGet: ['orders_products_id', 'products_price'],
			blindDetailFieldsGet: [],
			deliveryDetailFieldsGet: [],
			billingDetailFieldsGet: [],
			shipmentDetailFieldsGet: [],
		},
		() => ({ data: { orders: { orders: [{ orders_id: 100 }], totalOrders: 1 } } }),
		'n8n-nodes-onprintshop.onPrintShopOrders',
	);
	await new OnPrintShopOrders().execute.call(defaultOrderFix.context);
	const defQ = defaultOrderFix.graphqlRequests[0].query;
	for (const forbidden of ['order_coupons', 'shipping_gross_amount', 'shipping_discount_amount', 'item_discount_amount', 'discount_values', 'products_item_discount']) {
		assert.doesNotMatch(defQ, new RegExp(`\\b${forbidden}\\b`), `Default order.get leaked ${forbidden}`);
	}

	// Order.get with Nov 2026+ opt-in fields
	const optInOrderFix = createContext(
		{
			resource: 'order',
			operation: 'get',
			orderId: '101',
			orderFields: ['orders_id', 'shipping_gross_amount', 'shipping_discount_amount', 'item_discount_amount', 'discount_values'],
			customerFieldsGet: [],
			productFieldsGet: ['orders_products_id', 'products_item_discount', 'products_item_discount_text', 'products_item_discount_override'],
			blindDetailFieldsGet: [],
			deliveryDetailFieldsGet: [],
			billingDetailFieldsGet: [],
			shipmentDetailFieldsGet: [],
			orderCouponsFieldsGet: ['coupon_id', 'coupon_code', 'coupon_type', 'product_discount', 'shipping_discount', 'coupon_amount', 'sequence', 'auto_applied'],
		},
		() => ({ data: { orders: { orders: [{ orders_id: 101 }], totalOrders: 1 } } }),
		'n8n-nodes-onprintshop.onPrintShopOrders',
	);
	await new OnPrintShopOrders().execute.call(optInOrderFix.context);
	const optQ = optInOrderFix.graphqlRequests[0].query;
	for (const expected of ['shipping_gross_amount', 'shipping_discount_amount', 'item_discount_amount', 'discount_values', 'order_coupons', 'coupon_id', 'auto_applied', 'products_item_discount', 'products_item_discount_override']) {
		assert.match(optQ, new RegExp(`\\b${expected}\\b`), `Opt-in order.get missing ${expected}`);
	}

	// Order.getAll with order_coupons opt-in
	const optAllFix = createContext(
		{
			resource: 'order',
			operation: 'getAll',
			fetchAllPages: false,
			queryParameters: { limit: 5, offset: 0 },
			orderFieldsGetAll: ['orders_id', 'shipping_gross_amount'],
			customerFieldsGetAll: [],
			productFieldsGetAll: [],
			blindDetailFieldsGetAll: [],
			deliveryDetailFieldsGetAll: [],
			billingDetailFieldsGetAll: [],
			shipmentDetailFieldsGetAll: [],
			orderCouponsFieldsGetAll: ['coupon_code', 'coupon_amount'],
		},
		() => ({ data: { orders: { orders: [{ orders_id: 102 }], totalOrders: 1 } } }),
		'n8n-nodes-onprintshop.onPrintShopOrders',
	);
	await new OnPrintShopOrders().execute.call(optAllFix.context);
	assert.match(optAllFix.graphqlRequests[0].query, /order_coupons\s*\{\s*coupon_code/);

	// setOrder default vs coupon_codes + selected_shipping_type fix
	const setOrderDefault = createContext(
		{
			resource: 'mutation',
			operation: 'setOrder',
			setOrder_userid: 42,
			setOrder_order_id: 0,
			setOrder_order_title: 'Test',
			setOrder_selectedShippingType: 3,
			setOrder_couponCodes: '',
			setOrder_input: '{"productsArr":[]}',
		},
		() => ({ data: { setOrder: { result: true, message: 'ok', id: 1 } } }),
		'n8n-nodes-onprintshop.onPrintShopOrders',
	);
	await new OnPrintShopOrders().execute.call(setOrderDefault.context);
	assert.match(setOrderDefault.graphqlRequests[0].query, /selected_shipping_type/);
	assert.doesNotMatch(setOrderDefault.graphqlRequests[0].query, /selectedShippingType/);
	assert.doesNotMatch(setOrderDefault.graphqlRequests[0].query, /coupon_codes/);
	assert.strictEqual(setOrderDefault.graphqlRequests[0].variables.selected_shipping_type, 3);

	const setOrderCoupons = createContext(
		{
			resource: 'mutation',
			operation: 'setOrder',
			setOrder_userid: 42,
			setOrder_order_id: 0,
			setOrder_order_title: 'Test Coupons',
			setOrder_selectedShippingType: 3,
			setOrder_couponCodes: 'SAVE10,FREESHIP',
			setOrder_input: '{"productsArr":[]}',
		},
		() => ({ data: { setOrder: { result: true, message: 'ok', id: 2 } } }),
		'n8n-nodes-onprintshop.onPrintShopOrders',
	);
	await new OnPrintShopOrders().execute.call(setOrderCoupons.context);
	assert.match(setOrderCoupons.graphqlRequests[0].query, /coupon_codes:\s*\$coupon_codes/);
	assert.strictEqual(setOrderCoupons.graphqlRequests[0].variables.coupon_codes, 'SAVE10,FREESHIP');

	// productAdditionalOption.getMany default vs includeExternalLock
	const addOptDef = createContext(
		{ resource: 'productAdditionalOption', operation: 'getMany', productAdditionalOption_productsId: 10, productAdditionalOption_limit: 10, productAdditionalOption_offset: 0 },
		() => ({ data: { productAdditionalOptions: { productAdditionalOptions: [], totalProductAdditionalOptions: 0, currentCount: 0 } } }),
		'n8n-nodes-onprintshop.onPrintShopProductBuilder',
	);
	await new OnPrintShopProductBuilder().execute.call(addOptDef.context);
	assert.doesNotMatch(addOptDef.graphqlRequests[0].query, /\bexternal_lock\b/);

	const addOptLock = createContext(
		{ resource: 'productAdditionalOption', operation: 'getMany', productAdditionalOption_productsId: 10, productAdditionalOption_includeExternalLock: true, productAdditionalOption_limit: 10, productAdditionalOption_offset: 0 },
		() => ({ data: { productAdditionalOptions: { productAdditionalOptions: [], totalProductAdditionalOptions: 0, currentCount: 0 } } }),
		'n8n-nodes-onprintshop.onPrintShopProductBuilder',
	);
	await new OnPrintShopProductBuilder().execute.call(addOptLock.context);
	assert.match(addOptLock.graphqlRequests[0].query, /\bexternal_lock\b/);

	// storeLocation.getMany default vs includeStructuredAddress + storeLocation.set
	const locDef = createContext(
		{ resource: 'storeLocation', operation: 'getMany', storeLocation_limit: 10, storeLocation_offset: 0 },
		() => ({ data: { getStoreLocations: { storeLocations: [{ store_location_id: 1, store_address: '123 Main St' }], totalStoreLocations: 1, currentCount: 1 } } }),
		'n8n-nodes-onprintshop.onPrintShopStoreAdmin',
	);
	await new OnPrintShopStoreAdmin().execute.call(locDef.context);
	assert.match(locDef.graphqlRequests[0].query, /\bstore_address\b/);
	assert.doesNotMatch(locDef.graphqlRequests[0].query, /\baddress_1\b/);
	assert.doesNotMatch(locDef.graphqlRequests[0].query, /\bzip_code\b/);

	const locStruct = createContext(
		{ resource: 'storeLocation', operation: 'getMany', storeLocation_includeStructuredAddress: true, storeLocation_limit: 10, storeLocation_offset: 0 },
		() => ({ data: { getStoreLocations: { storeLocations: [{ store_location_id: 1, address_1: '123 Main St', zip_code: '12345' }], totalStoreLocations: 1, currentCount: 1 } } }),
		'n8n-nodes-onprintshop.onPrintShopStoreAdmin',
	);
	await new OnPrintShopStoreAdmin().execute.call(locStruct.context);
	for (const f of ['address_1', 'address_2', 'city', 'state', 'country', 'zip_code', 'notification_recipients']) {
		assert.match(locStruct.graphqlRequests[0].query, new RegExp(`\\b${f}\\b`), `Structured storeLocation missing ${f}`);
	}

	const locSet = createContext(
		{ resource: 'storeLocation', operation: 'set', storeLocation_inputs: '[{"store_location_id":1,"address_1":"123 Main St","zip_code":"12345"}]' },
		() => ({ data: { setStoreLocation: [{ index: 0, result: true, message: 'updated', id: 1 }] } }),
		'n8n-nodes-onprintshop.onPrintShopStoreAdmin',
	);
	await new OnPrintShopStoreAdmin().execute.call(locSet.context);
	assert.match(locSet.graphqlRequests[0].query, /mutation setStoreLocation/);
}

async function main() {
	verifyUiContract();
	await verifyLiveSafeDefaultsVsOptIn();
	console.log('Verified OPS Nov 2026 GraphQL contract: Live-safe defaults + opt-in Nov 2026 fields');
}

main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
