// Basic checks on an add-on file before it is saved into the extension folder
export function validateAddonText(text, id) {
	if (text.length < 200) return 'the file is too short';
	if (!/export\s+default\b/.test(text)) return 'it is not an add-on module';
	if (!new RegExp(`\\bid:\\s*['"]${id}['"]`).test(text)) return 'it does not belong to this add-on';
	if (!/[;}]\s*$/.test(text)) return 'the file looks cut off';
	return '';
}
