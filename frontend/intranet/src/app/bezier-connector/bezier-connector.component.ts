import { AfterViewInit, Component, ElementRef, EventEmitter, OnDestroy, Output, QueryList, ViewChild, ViewChildren } from '@angular/core';
import { Hint, HintComponent } from '../hint-ok/hint.component';

export enum BezierCurveDirection {
	eLEFT_TO_RIGHT,
	eRIGHT_TO_LEFT
}
export type Bezier = {from: ElementRef, to: ElementRef, fromCont: HTMLElement, toCont: HTMLElement, id: string, direction: BezierCurveDirection};

@Component({
	selector: 'app-bezier-connector',
	imports: [HintComponent],
	templateUrl: './bezier-connector.component.html',
	styleUrl: './bezier-connector.component.scss'
})
export class BezierConnectorComponent implements AfterViewInit, OnDestroy {
	
	protected beziers: Bezier[] = [];

	private observer?: MutationObserver;

	protected takeHintLTR: Hint = {
		color: 'var(--background)',
		text: "➔",
		tooltip: "Bild der Visitenkarte in Kunden übernehmen",
		textColor: '#000',
		clickable: true
	};

	protected takeHintRTL: Hint = {
		color: 'var(--background)',
		text: "⬅️",
		tooltip: "Bild vom Server in lokalen Stand übernehmen",
		textColor: '#000',
		clickable: true
	};

	@ViewChild('canvas')
	private canvas: ElementRef<HTMLCanvasElement> | undefined;

	private _buttons!: QueryList<HintComponent>;
	@ViewChildren('curveBtn')
	private set buttons(buttons: QueryList<HintComponent>) {
		this._buttons = buttons;
		this.repositionButtons(buttons);
	}

	@Output()
	public bezierClicked: EventEmitter<string> = new EventEmitter();

	constructor(private element: ElementRef) {}

	public addBezierOverlay(from: ElementRef<any>, fromContainer: HTMLElement, to: ElementRef<any>, toContainer: HTMLElement, id: string, direction: BezierCurveDirection) {
		this.beziers.push({from: from, to: to, fromCont: fromContainer, toCont: toContainer, id: id, direction: direction});
		this.redraw();
	}

	public clearBeziers() {
		this.beziers = [];
	}

	public redraw() {
		if (this.canvas) {
			let ownSize = this.canvas.nativeElement.getBoundingClientRect();
			this.canvas.nativeElement.width = ownSize.width;
			this.canvas.nativeElement.height = ownSize.height;
			let ctx = this.canvas.nativeElement.getContext('2d');

			if (ctx) {
				let ownPos = (this.element.nativeElement as HTMLElement).getBoundingClientRect();
				for (let bezier of this.beziers) {
					let bezierStartOrig = (bezier.from.nativeElement as HTMLElement).getBoundingClientRect();
					let bezierEndOrig = (bezier.to.nativeElement as HTMLElement).getBoundingClientRect();

					let bezierStartContOrig = bezier.fromCont.getBoundingClientRect();
					let bezierEndContOrig = bezier.toCont.getBoundingClientRect();

					let renderStart = {x: bezierStartOrig.x + bezierStartOrig.width - ownPos.x, y: bezierStartOrig.y + bezierStartOrig.height/2 - ownPos.y};
					let renderEnd = {x: bezierEndOrig.x - ownPos.x, y: bezierEndOrig.y + bezierEndOrig.height/2 - ownPos.y};

					let renderStartCont = {x: bezierStartContOrig.x + bezierStartContOrig.width - ownPos.x, y: bezierStartContOrig.y + bezierStartContOrig.height/2 - ownPos.y};
					let renderEndCont = {x: bezierEndContOrig.x - ownPos.x, y: bezierEndContOrig.y + bezierEndContOrig.height/2 - ownPos.y};

					ctx.strokeStyle = "red";
					ctx.fillStyle = "red";
					ctx.lineWidth = 2;

					ctx.beginPath();
					ctx.moveTo(renderStart.x, renderStart.y);
					ctx.lineTo(renderStartCont.x, renderStart.y);
					ctx.bezierCurveTo(renderEndCont.x, renderStartCont.y, renderStartCont.x, renderEnd.y, renderEndCont.x, renderEnd.y);
					ctx.lineTo(renderEnd.x, renderEnd.y);
					ctx.stroke();
					ctx.closePath();
					ctx.beginPath();
					ctx.moveTo(renderEnd.x, renderEnd.y);
					ctx.lineTo(renderEnd.x, renderEnd.y - 5);
					ctx.lineTo(renderEnd.x + 5, renderEnd.y);
					ctx.lineTo(renderEnd.x, renderEnd.y + 5);
					ctx.lineTo(renderEnd.x, renderEnd.y);
					ctx.fill();
					ctx.closePath();
				}
			}

			this.repositionButtons(this._buttons);
		}
	}

	repositionButtons(buttons: QueryList<HintComponent>) {
		let ownPos = (this.element.nativeElement as HTMLElement).getBoundingClientRect();
		let parentSize = (this.element.nativeElement as HTMLElement).parentElement?.getBoundingClientRect();
		for (let idx = 0; idx < buttons.length; idx++) {
			let button = buttons.get(idx);
			let bezier = this.beziers[idx];

			if (button && bezier && parentSize) {
				let bezierStartOrig = (bezier.from.nativeElement as HTMLElement).getBoundingClientRect();
				let bezierEndOrig = (bezier.to.nativeElement as HTMLElement).getBoundingClientRect();
	
				let bezierStartContOrig = bezier.fromCont.getBoundingClientRect();
				let bezierEndContOrig = bezier.toCont.getBoundingClientRect();
	
				let renderStart = {x: bezierStartOrig.x + bezierStartOrig.width - ownPos.x, y: bezierStartOrig.y + bezierStartOrig.height/2 - ownPos.y};
				let renderEnd = {x: bezierEndOrig.x - ownPos.x, y: bezierEndOrig.y + bezierEndOrig.height/2 - ownPos.y};
	
				let renderStartCont = {x: bezierStartContOrig.x + bezierStartContOrig.width - ownPos.x, y: bezierStartContOrig.y + bezierStartContOrig.height/2 - ownPos.y};
				let renderEndCont = {x: bezierEndContOrig.x - ownPos.x, y: bezierEndContOrig.y + bezierEndContOrig.height/2 - ownPos.y};
	
				let x = (renderStartCont.x + (renderEndCont.x - renderStartCont.x) / 2) / parentSize.width * 100;
				let y = (renderStart.y + (renderEnd.y - renderStart.y) / 2) / parentSize.height * 100;
	
				button!.getDOM().nativeElement.style.top = y + "%";
				button!.getDOM().nativeElement.style.left = x + "%";
			}
		}
	}

	ngAfterViewInit(): void {
		let parent = (this.element.nativeElement as HTMLElement).parentElement;

		if (parent) {
			this.observer = new MutationObserver((mutations) => {
				this.redraw();
			});

			this.observer.observe(parent, {
				childList: true,
				subtree: true
			});
		}
	}

	ngOnDestroy(): void {
		if (this.observer) {
			this.observer.disconnect();
			this.observer = undefined;
		}
	}

	processClick(id: string) {
		this.bezierClicked.emit(id);
	}

	hintFromCurve(curve: Bezier) {
		return curve.direction == BezierCurveDirection.eLEFT_TO_RIGHT ? this.takeHintLTR : this.takeHintRTL;
	}
}
