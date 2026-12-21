// SPDX-License-Identifier: MIT
pragma solidity 0.9.0;
interface ShieldedCashToken {
    function balanceOf(address) external view returns(uint256);
    function transfer(address,uint256) external returns(bool);
    function transferFrom(address,address,uint256) external returns(bool);
}

/// V2 custody pilot. The custodian controls native ZEC and verifies receipts off-chain.
/// Clients commit to the borrower's Zcash recipient and transaction IDs with secret salts
/// scoped by chain, vault, borrower and purpose. No openings are required on BSC.
/// The EVM cannot check the contents of opaque commitments or enforce a Zcash payout.
/// The custodian's transparent vault, amounts, timing and BSC accounts remain public.
contract CustodyShielded {
    uint256 public constant version = 2;
    ShieldedCashToken constant USD = ShieldedCashToken(0x55d398326f99059fF775485246999027B3197955);
    uint256 public constant CAP = 2 ether;
    uint256 constant CENT = 0.01 ether;
    function terms(uint256 principal) public pure returns(uint256 due, uint256 lenderPart) {
        return (principal+principal*12*7/36500,principal*8*7/36500);
    }
    address public custodian;
    bytes20 public vault;
    enum Stage {None, Reserved, Reported, Active, Refund, Sending, Closed, Expired, AwaitingReceipt}
    struct Loan {
        Stage stage;
        bytes20 recipient; // Truncated return address commitment
        uint64 started;
        uint64 until;
        uint32 amount;
        bytes32 deposit; // Deposit commitment
        bytes32 payout; // Return commitment
        uint64 released;
        uint128 principal;
    }
    mapping(address=>Loan) public loans;
    mapping(address=>bool) public member;
    // Replay protection for accepted commitments within this pool. The custodian
    // must check for attempts to reuse a Zcash transfer with a different salt.
    mapping(bytes32=>bool) public used;
    address[] public borrowers;
    uint256 public cash;
    uint256 public reserved;
    uint256 public lent;
    uint256 public fees;
    uint256 public shares;
    mapping(address=>uint256) public units;
    bool public paused;
    bool private busy;
    event Access(address indexed user,bool allowed);
    event Position(address indexed user,Stage stage,bytes32 referenceId);
    event Supply(address indexed user,uint256 amount,uint256 issued);
    event Withdraw(address indexed user,uint256 amount,uint256 burned);
    event Interest(address indexed borrower,uint256 lenderYield,uint256 spread);
    event FeeWithdrawal(uint256 amount);
    event Pause(bool stopped);
    modifier onlyDesk(){require(msg.sender==custodian);_;}
    modifier locked(){require(!busy);busy=true;_;busy=false;}
    constructor(address desk,bytes20 zec){
        require(block.chainid==56 && desk!=address(0) && zec!=0);
        require(address(USD).codehash==0x97a48aa4c129657440dafdacd4c836389734d28cc4a0ca7403e68da660a74a59);
        custodian=desk; vault=zec; member[desk]=true;
    }
    function invite(address user,bool allowed) external onlyDesk {
        require(user!=address(0) && user!=custodian && user!=address(this));
        member[user]=allowed; emit Access(user,allowed);
    }
    function pause(bool stopped) external onlyDesk {paused=stopped; emit Pause(stopped);}
    function count() external view returns(uint256){return borrowers.length;}
    function move(address from,address to,uint256 amount) private {
        uint256 beforeTo=USD.balanceOf(to);
        uint256 beforeFrom=USD.balanceOf(from);
        require(from==address(this)?USD.transfer(to,amount):USD.transferFrom(from,to,amount));
        require(USD.balanceOf(to)==beforeTo+amount && USD.balanceOf(from)==beforeFrom-amount);
    }
    // Admit liquidity between lending rounds. No last-second dilution of earned interest.
    function supply(uint256 amount,uint256 minUnits) external locked {
        require(!paused && member[msg.sender] && reserved+lent==0 && amount>=0.01 ether && cash+amount<=CAP);
        uint256 issued=shares==0?amount:amount*shares/cash;
        require(issued>0 && issued>=minUnits);
        move(msg.sender,address(this),amount);
        cash+=amount; shares+=issued; units[msg.sender]+=issued;
        emit Supply(msg.sender,amount,issued);
    }
    function redeem(uint256 n,uint256 minimum) external locked {
        require(n!=0 && n<=units[msg.sender]);
        uint256 paid=n*(cash+lent)/shares;
        require(paid>=minimum && paid>0 && paid<=cash-reserved);
        shares-=n; units[msg.sender]-=n; cash-=paid;
        move(address(this),msg.sender,paid);
        emit Withdraw(msg.sender,paid,n);
    }
    function reserve(bytes20 addressCommitment,uint256 principal,uint32 zat) external {
        Loan storage l=loans[msg.sender];
        require(!paused && member[msg.sender] && msg.sender!=custodian && l.stage==Stage.None);
        require(addressCommitment!=0 && addressCommitment!=vault && borrowers.length<32);
        // Lock both the quote and the unique Zcash amount. Concurrent reservations must re-quote.
        require(principal>=CENT && principal<=CAP && principal % CENT==0);
        require(reserved+principal<=cash && lent+reserved+principal<=CAP);
        require(zat>=50000 && zat<=1000000 && zat % 100 == borrowers.length+1);
        l.principal=uint128(principal);
        reserved+=principal;
        borrowers.push(msg.sender);
        l.started=uint64(block.timestamp); l.until=uint64(block.timestamp+1 days);
        l.amount=zat;
        l.recipient=addressCommitment; l.stage=Stage.Reserved;
        emit Position(msg.sender,l.stage,0);
    }
    function report(bytes32 depositCommitment) external {
        Loan storage l=loans[msg.sender];
        require((l.stage==Stage.Reserved || l.stage==Stage.Expired) && depositCommitment!=0 && !used[depositCommitment]);
        // Never let an untrusted report consume someone else's commitment.
        if(l.stage==Stage.Expired) l.stage=Stage.Refund;
        else l.stage=Stage.Reported;
        l.deposit=depositCommitment;
        emit Position(msg.sender,l.stage,depositCommitment);
    }
    function correct(bytes32 depositCommitment) external {
        Loan storage l=loans[msg.sender];
        require((l.stage==Stage.Reported||(l.stage==Stage.Refund && l.released==0)) && depositCommitment!=0 && !used[depositCommitment]);
        l.deposit=depositCommitment;
        emit Position(msg.sender,l.stage,depositCommitment);
    }
    function release(address who,bytes32 depositCommitment) external onlyDesk locked {
        Loan storage l=loans[who];
        require(!paused && member[who] && l.stage==Stage.Reported && l.deposit==depositCommitment && !used[depositCommitment] && block.timestamp<l.until);
        used[depositCommitment]=true;
        l.stage=Stage.Active; l.until=uint64(block.timestamp+7 days);
        reserved-=l.principal; cash-=l.principal; lent+=l.principal;
        move(address(this),who,l.principal);
        emit Position(who,l.stage,depositCommitment);
    }
    function cancel(address who) external {
        Loan storage l=loans[who];
        require(l.stage==Stage.Reserved || l.stage==Stage.Reported);
        require(msg.sender==who || msg.sender==custodian || block.timestamp>=l.until);
        reserved-=l.principal;
        l.stage=l.deposit==0 ? Stage.Expired:Stage.Refund;
        emit Position(who,l.stage,l.deposit);
    }
    function repay() external locked {
        Loan storage l=loans[msg.sender];
        require(l.stage==Stage.Active);
        (uint256 due,uint256 lenderPart)=terms(l.principal);
        uint256 spread=due-l.principal-lenderPart;
        move(msg.sender,address(this),due);
        lent-=l.principal; cash+=l.principal+lenderPart; fees+=spread;
        l.stage=Stage.Refund; l.released=uint64(block.timestamp);
        emit Interest(msg.sender,lenderPart,spread);
        emit Position(msg.sender,l.stage,l.deposit);
    }
    function collect() external onlyDesk locked {
        uint256 amount=fees; require(amount>0); fees=0;
        move(address(this),custodian,amount); emit FeeWithdrawal(amount);
    }
    // Claim a single payout job before invoking Noir. Never automatically retry a ZEC send.
    function beginReturn(address who,bytes32 depositCommitment) external onlyDesk {
        Loan storage l=loans[who];
        require(l.stage==Stage.Refund && l.deposit==depositCommitment && depositCommitment!=0);
        if(l.released==0){require(!used[depositCommitment]);used[depositCommitment]=true;}
        l.stage=Stage.Sending; l.released=uint64(block.timestamp);
        emit Position(who,l.stage,depositCommitment);
    }
    // The custodian records exactly one payout. Only the borrower can confirm receipt.
    function close(address who,bytes32 payoutCommitment) external onlyDesk {
        Loan storage l=loans[who];
        require(l.stage==Stage.Sending && payoutCommitment!=0 && !used[payoutCommitment]);
        used[payoutCommitment]=true;
        l.payout=payoutCommitment;
        l.stage=Stage.AwaitingReceipt;
        emit Position(who,l.stage,payoutCommitment);
    }
    function acknowledge(bytes32 payoutCommitment) external {
        Loan storage l=loans[msg.sender];
        require(l.stage==Stage.AwaitingReceipt && l.payout==payoutCommitment);
        l.stage=Stage.Closed;
        emit Position(msg.sender,l.stage,payoutCommitment);
    }
}
