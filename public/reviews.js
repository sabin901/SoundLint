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
    let guest = '';
    try {
        guest = localStorage.getItem('wd:guest') || '';
    }
    catch { /* session only */ }
    function identity() {
        signUp.hidden = !!guest;
        form.hidden = !guest;
        name.textContent = guest;
    }
    identity();
    signUp.onsubmit = event => {
        event.preventDefault();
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
    };
    function render() {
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
            meta.textContent = review.guest + ' · Guest · ' + new Date(review.created).toLocaleDateString();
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
                    : response.status === 400 ? 'Check the model, rating and review length.' : 'Reviews unavailable. Your review was not published.';
                return;
            }
            const published = await response.json();
            version++;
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
            submit.disabled = false;
        }
    };
    return async () => {
        const request = ++version;
        status.textContent = 'Loading reviews…';
        try {
            const response = await fetch('/api/reviews');
            if (!response.ok)
                throw new Error();
            const data = await response.json();
            if (!Array.isArray(data))
                throw new Error();
            if (request !== version)
                return;
            entries = data;
            render();
        }
        catch {
            if (request === version)
                status.textContent = 'Shared reviews unavailable. Connect to a configured review server.';
        }
    };
}
