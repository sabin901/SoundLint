import { LISTENING_PROFILES, listeningScore } from './engine.mjs';
export function setupListening(getContext, pauseOtherAudio) {
    const profile = document.querySelector('#listen-profile');
    const player = document.querySelector('#reference-player');
    const fileInput = document.querySelector('#reference-file');
    const rows = document.getElementById('ratings');
    const note = document.getElementById('sample-note');
    const record = document.querySelector('#record-voice');
    const save = document.querySelector('#export-listening');
    const voice = document.getElementById('voice-label');
    let output = '';
    let input = '';
    let ratings = {};
    let playerSource;
    let clipUrl = '';
    let capture;
    let generation = 0;
    function refresh() {
        const review = listeningScore(profile.value, ratings);
        const result = document.getElementById('listen-result');
        result.textContent = review.score === null ? '— / 100' : review.score + ' / 100';
        document.getElementById('group-results').replaceChildren(...review.groups.map(group => {
            const line = document.createElement('p');
            line.textContent = group.name + ' · ' + (group.score === null
                ? group.completed + ' of ' + group.items.length + ' rated'
                : group.items.map(item => item.points).join(' + ') + ' → ' + group.score + '/100');
            return line;
        }));
        save.disabled = review.score === null;
    }
    function renderRows() {
        const groups = LISTENING_PROFILES[profile.value];
        document.getElementById('music-test').hidden = !groups.Playback;
        document.getElementById('speech-test').hidden = !groups.Microphone;
        document.getElementById('listen-route').textContent = 'Output · ' + (output || 'System default');
        rows.replaceChildren();
        for (const [name, criteria] of Object.entries(groups)) {
            const heading = document.createElement('h3');
            heading.textContent = name;
            rows.append(heading);
            for (const [label, guide] of criteria) {
                const row = document.createElement('div');
                row.className = 'criterion';
                const copy = document.createElement('div');
                const title = document.createElement('strong');
                title.textContent = label;
                const hint = document.createElement('p');
                hint.textContent = guide;
                copy.append(title, hint);
                const choices = document.createElement('div');
                choices.setAttribute('role', 'radiogroup');
                choices.setAttribute('aria-label', label);
                for (let i = 1; i <= 5; i++) {
                    const option = document.createElement('label');
                    const radio = document.createElement('input');
                    radio.type = 'radio';
                    radio.name = label;
                    radio.value = String(i);
                    radio.addEventListener('change', () => { ratings[label] = i; refresh(); });
                    option.append(radio, String(i));
                    choices.append(option);
                }
                row.append(copy, choices);
                rows.append(row);
            }
        }
        refresh();
    }
    function clearClip() {
        player.pause();
        player.removeAttribute('src');
        player.load();
        player.hidden = true;
        if (clipUrl)
            URL.revokeObjectURL(clipUrl);
        clipUrl = '';
    }
    function loadClip(blob) {
        clearClip();
        const ctx = getContext();
        if (!playerSource) {
            playerSource = ctx.createMediaElementSource(player);
            playerSource.connect(ctx.destination);
        }
        clipUrl = URL.createObjectURL(blob);
        player.src = clipUrl;
        player.hidden = false;
    }
    function stop() {
        generation++;
        player.pause();
        if (capture?.state === 'recording')
            capture.stop();
        capture?.stream.getTracks().forEach(t => t.stop());
        capture = undefined;
        player.hidden = !clipUrl;
        record.disabled = false;
        document.getElementById('voice-action').textContent = 'Record 6 seconds';
    }
    function reset() {
        stop();
        clearClip();
        voice.textContent = '';
        input = '';
        ratings = {};
        note.textContent = 'Audio stays in this tab.';
        renderRows();
    }
    player.onplay = () => { pauseOtherAudio(); getContext(); };
    player.onerror = () => { note.textContent = 'Cannot play this clip. Choose another recording.'; };
    fileInput.onchange = () => {
        const file = fileInput.files?.[0];
        if (!file)
            return;
        fileInput.value = '';
        stop();
        loadClip(file);
        voice.textContent = '';
        input = '';
        note.textContent = file.name;
    };
    record.onclick = async () => {
        if (capture) {
            capture.stop();
            return;
        }
        const token = ++generation;
        pauseOtherAudio();
        player.pause();
        player.hidden = true;
        record.disabled = true;
        note.textContent = 'Waiting for microphone permission…';
        let stream;
        try {
            getContext();
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            if (token !== generation) {
                stream.getTracks().forEach(t => t.stop());
                return;
            }
            const recorder = new MediaRecorder(stream);
            const chunks = [];
            recorder.ondataavailable = e => { if (e.data.size)
                chunks.push(e.data); };
            const timeout = window.setTimeout(() => {
                if (recorder.state === 'recording')
                    recorder.stop();
            }, 6000);
            recorder.onstop = () => {
                clearTimeout(timeout);
                recorder.stream.getTracks().forEach(t => t.stop());
                if (token !== generation)
                    return;
                stop();
                if (!chunks.length) {
                    note.textContent = 'No sample captured. Try again.';
                    return;
                }
                loadClip(new Blob(chunks, { type: recorder.mimeType }));
                note.textContent = 'Play the sample to check your voice. Recording again replaces this clip.';
            };
            recorder.start();
            capture = recorder;
            const label = stream.getAudioTracks()[0]?.label || 'System microphone';
            if (input && input !== label) {
                ratings = {};
                renderRows();
            }
            input = label;
            voice.textContent = 'Input · ' + input;
            note.textContent = 'Recording…';
            document.getElementById('voice-action').textContent = 'Stop recording';
            record.disabled = false;
        }
        catch {
            stream?.getTracks().forEach(t => t.stop());
            if (token === generation) {
                stop();
                note.textContent = 'Recording unavailable. Check microphone permission and the system input.';
            }
        }
    };
    profile.onchange = reset;
    document.getElementById('clear-listening').onclick = reset;
    save.onclick = () => {
        const report = { ...listeningScore(profile.value, ratings), output, input,
            timestamp: new Date().toISOString(), formula: 'Mean of (rating - 1) × 25 within each group, then mean of groups.' };
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
        link.download = 'soundlint-listening.json';
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    };
    window.addEventListener('pagehide', () => { stop(); clearClip(); });
    renderRows();
    let userPickedProfile = false;
    profile.addEventListener('change', () => { userPickedProfile = true; });
    return {
        leave() {
            if (capture || record.disabled)
                note.textContent = 'Recording cancelled.';
            stop();
        },
        route(label, shape) {
            const previous = output;
            output = label;
            document.getElementById('listen-route').textContent = 'Output · ' + (label || 'System default');
            // Only reset ratings/clips when switching between two different known devices (never on initial label unlock).
            if (!previous || previous === label) {
                if (!userPickedProfile && !previous && (shape === 'earbuds' || shape === 'over-ear' || shape === 'speaker')) {
                    const nextProfile = shape === 'over-ear' ? 'headphones' : shape;
                    if (profile.value !== nextProfile) {
                        profile.value = nextProfile;
                        ratings = {};
                        renderRows();
                    }
                }
                return;
            }
            if (!userPickedProfile && (shape === 'earbuds' || shape === 'over-ear' || shape === 'speaker')) {
                profile.value = shape === 'over-ear' ? 'headphones' : shape;
            }
            reset();
        }
    };
}
