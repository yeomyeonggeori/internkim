export async function echoCancelledOutputOf(context: AudioContext): Promise<AudioNode> {
	if (typeof RTCPeerConnection === 'undefined') return context.destination;
	const destination = context.createMediaStreamDestination();
	const player = new Audio();
	player.srcObject = await loopedThroughWebRTC(destination.stream);
	await player.play();
	return destination;
}

async function loopedThroughWebRTC(stream: MediaStream): Promise<MediaStream> {
	const sending = new RTCPeerConnection();
	const receiving = new RTCPeerConnection();
	sending.onicecandidate = (event) => void (event.candidate && receiving.addIceCandidate(event.candidate));
	receiving.onicecandidate = (event) => void (event.candidate && sending.addIceCandidate(event.candidate));
	const received = new Promise<MediaStream>((resolve) => {
		receiving.ontrack = (event) => resolve(event.streams[0] ?? new MediaStream([event.track]));
	});
	for (const track of stream.getTracks()) sending.addTrack(track, stream);
	const offer = await sending.createOffer();
	await sending.setLocalDescription(offer);
	await receiving.setRemoteDescription(offer);
	const answer = await receiving.createAnswer();
	await receiving.setLocalDescription(answer);
	await sending.setRemoteDescription(answer);
	return received;
}
