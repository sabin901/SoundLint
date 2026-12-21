export function setupReviews() {
    const signUp = document.querySelector('#guest-form');
    const form = document.querySelector('#review-form');
    const input = document.querySelector('#guest-name');
    const name = document.querySelector('#review-author');
    const list = document.querySelector('#review-list');
    const status = document.querySelector('#review-status');
    const feedback = document.querySelector('#review-feedback');
    const submit = document.querySelector('#publish-review');
    const filter = document.querySelector('#review-filter');
    let entries = [];
    let loadError = '';
    let available = true;
    let guest = '';
    try {
        guest = localStorage.getItem('wd:guest') || '';
    }
    catch { /* session only */ }
    function syncAvailability() {
        for (const el of signUp.querySelectorAll('input, button')) {
            el.disabled = !available;
        }
        for (const el of form.querySelectorAll('input, select, textarea, button')) {
            el.disabled = !available;
        }
        filter.disabled = !available;
    }
    function identity() {
        signUp.hidden = !available || !!guest;
        form.hidden = !available || !guest;
        name.textContent = guest;
        syncAvailability();
    }
    identity();
    signUp.onsubmit = event => {
        event.preventDefault();
        if (!available)
            return;
        guest = input.value.trim();
        if (guest.length < 2) {
            guest = '';
            feedback.textContent = 'Choose a name with at least two characters.';
            return;
        }
        feedback.textContent = '';
        try {
            localStorage.setItem('wd:guest', guest);
        }
        catch { /* session only */ }
        identity();
        form.querySelector('input[name="device"]')?.focus();
    };
    document.querySelector('#guest-leave').onclick = () => {
        guest = '';
        try {
            localStorage.removeItem('wd:guest');
        }
        catch { /* session only */ }
        form.reset();
        signUp.reset();
        feedback.textContent = '';
        identity();
        if (available)
            input.focus();
    };
    function render() {
        if (loadError) {
            status.textContent = loadError;
            list.replaceChildren();
            return;
        }
        const query = filter.value.trim().toLowerCase();
        const selected = entries.filter(item => item.device.toLowerCase().includes(query));
        status.textContent = selected.length ? '' : query ? 'No matching reviews.' : 'Be the first to review a device.';
        list.replaceChildren();
        for (const review of selected) {
            const item = document.createElement('article');
            const heading = document.createElement('h3');
            heading.textContent = review.device + ' · ' + review.rating + '/5';
            const meta = document.createElement('p');
            meta.className = 'muted';
            const parsedDate = Date.parse(review.created);
            const dateLabel = Number.isFinite(parsedDate) ? new Date(parsedDate).toLocaleDateString() : 'Unknown date';
            meta.textContent = review.guest + ' · Guest · ' + dateLabel;
            const body = document.createElement('p');
            body.textContent = review.body;
            item.append(heading, meta, body);
            list.append(item);
        }
    }
    filter.oninput = render;
    let version = 0;
    form.onsubmit = async (event) => {
        event.preventDefault();
        if (!available)
            return;
        const data = new FormData(form);
        const review = { guest, device: data.get('device'), rating: Number(data.get('rating')), body: data.get('body') };
        submit.disabled = true;
        feedback.textContent = 'Publishing…';
        try {
            const response = await fetch('/api/reviews', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(review)
            });
            if (response.status !== 201) {
                feedback.textContent = response.status === 429 ? 'Please wait a minute before posting again.'
                    : response.status === 400 ? 'Check the model, rating and review length.'
                        : response.status === 403 ? 'Request blocked by origin check. Open SoundLint directly to post.'
                            : response.status === 415 ? 'Unsupported request format. Refresh and try again.'
                                : 'Community reviews are unavailable right now. Your review was not published.';
                return;
            }
            const published = await response.json();
            version++;
            loadError = '';
            entries = [published, ...entries].slice(0, 200);
            filter.value = '';
            render();
            form.reset();
            feedback.textContent = 'Review published.';
        }
        catch {
            feedback.textContent = 'Could not confirm publication. Refresh before retrying.';
        }
        finally {
            submit.disabled = !available;
        }
    };
    return async () => {
        const request = ++version;
        status.textContent = 'Loading reviews…';
        try {
            const response = await fetch('/api/reviews');
            if (request !== version)
                return;
            if (response.status === 503) {
                available = false;
                entries = [];
                loadError = 'Community reviews are not enabled on this deployment yet. All local diagnostics and audio tools work normally.';
                identity();
                render();
                return;
            }
            if (!response.ok)
                throw new Error('HTTP ' + response.status);
            const data = await response.json();
            if (!Array.isArray(data))
                throw new Error('Invalid response');
            if (request !== version)
                return;
            available = true;
            loadError = '';
            entries = data;
            identity();
            render();
        }
        catch {
            if (request === version) {
                available = false;
                entries = [];
                loadError = 'Community reviews could not be loaded right now. Refresh later to retry.';
                identity();
                render();
            }
        }
    };
}
