const headerEl = document.getElementById('header');
fetch('/header.html')
	.then(res => { if (!res.ok) throw new Error(res.status); return res.text(); })
	.then(data => { if (headerEl) headerEl.innerHTML = data; })
	.catch(() => {
		// Keep the site navigable if the shared header cannot load
		if (headerEl) headerEl.innerHTML = '<nav style="padding:12px 16px"><a href="/" style="color:inherit;text-decoration:none;font-weight:700">ProElectricCoder</a> · <a href="/Projects/" style="color:inherit">Projects</a></nav>';
	});
