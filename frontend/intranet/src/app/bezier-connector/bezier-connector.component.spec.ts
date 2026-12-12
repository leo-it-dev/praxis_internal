import { ComponentFixture, TestBed } from '@angular/core/testing';

import { BezierConnectorComponent } from './bezier-connector.component';

describe('BezierConnectorComponent', () => {
  let component: BezierConnectorComponent;
  let fixture: ComponentFixture<BezierConnectorComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BezierConnectorComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(BezierConnectorComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
