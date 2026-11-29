# The bridge worker is in Python

Everything else is TypeScript, but `apps/bridge` is Python. LiveKit's agent framework and Sarvam's speech SDKs are more mature in Python, and that is where the per-participant audio, Saaras transcription and keypad handling happen. The worker talks to the rest of the system only over HTTP and the database, so the two languages never share code.
