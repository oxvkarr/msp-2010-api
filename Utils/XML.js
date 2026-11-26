const xml2js = require("xml2js");
const { setError } = require("./ErrorManager.js");

exports.buildXML = (action, object, ticket = "null") => {
	let obj = {
		"soap:Envelope": {
			$: {
				"xmlns:xsi": "http://www.w3.org/2001/XMLSchema-instance",
				"xmlns:xsd": "http://www.w3.org/2001/XMLSchema",
				"xmlns:soap": "http://schemas.xmlsoap.org/soap/envelope/"
			},
			"soap:Body": {}
		}
	};

	if (ticket != "null") {
		obj["soap:Envelope"]["soap:Header"] = {
			TicketHeader: {
				$: {
					xmlns: "http://moviestarplanet.com/"
				},
				Ticket: ticket
			}
		};
	}

	obj["soap:Envelope"]["soap:Body"][action + "Response"] = {
		$: {
			xmlns: "http://moviestarplanet.com/"
		}
	};
	obj["soap:Envelope"]["soap:Body"][action + "Response"][action + "Result"] =
		object;

	return new xml2js.Builder().buildObject(obj);
};

exports.buildXMLnull = (action, ticket = "null") => {
	let obj = {
		"soap:Envelope": {
			$: {
				"xmlns:xsi": "http://www.w3.org/2001/XMLSchema-instance",
				"xmlns:xsd": "http://www.w3.org/2001/XMLSchema",
				"xmlns:soap": "http://schemas.xmlsoap.org/soap/envelope/"
			},
			"soap:Body": {}
		}
	};

	if (ticket != "null") {
		obj["soap:Envelope"]["soap:Header"] = {
			TicketHeader: {
				$: {
					xmlns: "http://moviestarplanet.com/"
				},
				Ticket: ticket
			}
		};
	}

	obj["soap:Envelope"]["soap:Body"][action + "Response"] = {
		$: {
			xmlns: "http://moviestarplanet.com/"
		}
	};
	return new xml2js.Builder().buildObject(obj);
};

const sanitizeJSON = (exports.sanitizeJSON = v => {
	if (v instanceof Object) {
		for (let key in v) {
			if (/^\$/.test(key)) delete v[key];
			else sanitizeJSON(v[key]);
		}
	}

	return v;
});

exports.parseRawXml = xmlObj => {
	try {
		// Convert empty object to object (so we can use properties on it)
		// This is a workaround for the xml2js library and we should not use it
		xmlObj = JSON.parse(JSON.stringify(xmlObj));

		const byLocalName = (object, name) => {
			if (!object || typeof object !== "object") return undefined;
			const key = Object.keys(object).find(k => k.split(":").pop() === name);
			return key === undefined ? undefined : object[key];
		};
		const envelope = byLocalName(xmlObj, "Envelope");
		let body = byLocalName(envelope, "Body")[0];
		if (body == "" || body == null) return "";

		body = body[Object.keys(body)[0]];

		let result = loopXmlData(body);

		const header = byLocalName(envelope, "Header");
		if (header && header[0]) {
			const ticketHeader = byLocalName(header[0], "TicketHeader");
			const ticket = ticketHeader && byLocalName(ticketHeader[0], "Ticket");
			if (ticket) result.TicketHeader = { Ticket: ticket[0] };
		}

		return result;
	} catch {
		setError("Could not parse SOAP envelope.");
		return "ERROR";
	}
};

function loopXmlData(xml, field = "") {
	if (Array.isArray(xml) && xml.length == 1) {
		if (typeof xml[0] === "object" && xml[0] !== null)
			return loopXmlData(xml[0]);

		if (xml[0] == "false" || xml[0] == "true") return xml[0] == "true";
		if (xml[0] == null) return null;
		if (/^(username|password|name|oldPassword|newPassword)$/i.test(field)) return String(xml[0]);
		if (!isNaN(xml[0])) return Number(xml[0]);

		return xml[0];
	}

	if (Array.isArray(xml)) {
		let result = [];

		for (let element of xml) {
			if (typeof element === "object" && element !== null) {
				result.push(loopXmlData(element));

				continue;
			}

			if (element == "false" || element == "true") {
				result.push(element == "true");

				continue;
			}

			if (element == null) {
				result.push(null);

				continue;
			}

			if (!isNaN(element)) {
				result.push(parseInt(element));

				continue;
			}

			result.push(element);
		}
		return result;
	}

	if (typeof xml === "object" && xml !== null) {
		let output = {};

		for (let name in xml) {
			if (name == "$") continue;

			let result = loopXmlData(xml[name], name.split(":").pop());
			if (
				typeof result === "object" &&
				result !== null &&
				Object.keys(result).length == 0
			)
				result = null;

			output[name.split(":").pop()] = result;
		}

		return output;
	}

	return null;
}
