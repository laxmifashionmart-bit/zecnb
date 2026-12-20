// SPDX-License-Identifier: MIT
pragma solidity 0.9.0;

import "./MainnetLoan.sol";

/// Single-use pilot. Two operators control native custody and attestations.
/// BSC does not verify Zcash consensus. Never reuse the vault or its keys.
contract MainnetBridge {
    string public constant name="ZECNB single loan receipt";
    string public constant symbol="zZEC";
    uint8 public constant decimals=8;
    uint256 public constant LOT=300000;
    uint256 public constant PAYOUT=280000; // 20,000 zat reserved for the miner
    enum Phase { Awaiting, Backed, Redeeming, Paid }
    Phase public phase;
    uint256 public totalSupply;
    address public borrower;
    address public lender;
    address public constant dollar=0x55d398326f99059fF775485246999027B3197955;
    address[3] public signers;
    mapping(address=>uint256) public lastReady;
    event OperatorReady(address indexed who,uint256 at);
    MainnetLoan public loan;
    bytes20 public vault;
    bytes20 public destination;
    bytes32 public depositId;
    uint32 public outputIndex;
    bytes32 public payoutId;
    bool public paused;
    mapping(address=>bool) public operator;
    mapping(address=>uint256) public balanceOf;
    mapping(address=>mapping(address=>uint256)) public allowance;
    mapping(bytes32=>mapping(address=>bool)) public voted;
    mapping(bytes32=>uint8) public votes;
    event Transfer(address indexed from,address indexed to,uint256 value);
    event Approval(address indexed owner,address indexed spender,uint256 value);
    event Observed(bytes32 indexed observation,address indexed signer);
    event Minted(bytes32 indexed txid,uint32 vout,address indexed recipient);
    event Redemption(address indexed owner,bytes20 indexed recipient,uint256 amount);
    event Paid(bytes32 indexed txid);
    event Halted(address indexed by);
    constructor(address supplier,address recipient,bytes20 scriptHash,address[3] memory quorum) {
        require(block.chainid==56 && scriptHash!=bytes20(0));
        require(dollar.codehash==0x97a48aa4c129657440dafdacd4c836389734d28cc4a0ca7403e68da660a74a59);
        signers=quorum;
        for(uint256 i=0;i<3;i++) {
            address who=signers[i];
            require(who!=address(0) && who!=supplier && who!=recipient && !operator[who]);
            operator[who]=true;
        }
        lender=supplier;
        borrower=recipient;
        vault=scriptHash;
        loan=new MainnetLoan(supplier,recipient);
    }
    // Fresh operator confirmations gate new exposure only. Exits never depend on a heartbeat.
    function heartbeat() external {
        require(operator[msg.sender] && !paused && phase<=Phase.Backed);
        lastReady[msg.sender]=block.timestamp;
        emit OperatorReady(msg.sender,block.timestamp);
    }
    function ready() external view returns(bool) {
        if(paused || phase>Phase.Backed) return false;
        uint256 count;
        for(uint256 i=0;i<3;i++) {
            uint256 seen=lastReady[signers[i]];
            if(seen!=0 && seen+30 minutes>block.timestamp) count++;
        }
        return count>=2;

    }
    // A single operator can permanently stop new exposure in this one-use vault.
    // Minting an already received deposit, repayment and exits remain possible.
    function halt() external {
        require(operator[msg.sender]);
        paused=true;
        emit Halted(msg.sender);
    }
    function attest(bytes32 id) private returns(bool) {
        require(operator[msg.sender] && !voted[id][msg.sender]);
        voted[id][msg.sender]=true;
        emit Observed(id,msg.sender);
        return ++votes[id]==2;
    }
    function confirmDeposit(bytes32 txid,uint32 index) external {
        require(phase==Phase.Awaiting && txid!=0);
        if(!attest(keccak256(abi.encode(phase,txid,index)))) return;
        phase=Phase.Backed;
        depositId=txid;
        outputIndex=index;
        totalSupply=LOT;
        balanceOf[borrower]=LOT;
        emit Transfer(address(0),borrower,LOT);
        emit Minted(txid,index,borrower);
    }
    function approve(address spender,uint256 value) external returns(bool) {
        require(msg.sender==borrower && spender==address(loan));
        require(value==0 || (!paused && value==LOT && balanceOf[msg.sender]==LOT));
        allowance[msg.sender][spender]=value;
        emit Approval(msg.sender,spender,value);
        return true;
    }
    function transferFrom(address from,address to,uint256 value) external returns(bool) {
        require(!paused && msg.sender==address(loan) && from==borrower && to==msg.sender && value==LOT);
        allowance[from][msg.sender]-=value;
        balanceOf[from]-=value;
        balanceOf[to]+=value;
        emit Transfer(from,to,value);
        return true;
    }
    function transfer(address to,uint256 value) external returns(bool) {
        require(msg.sender==address(loan) && (to==borrower || to==lender) && value==LOT);
        balanceOf[msg.sender]-=value;
        balanceOf[to]+=value;
        emit Transfer(msg.sender,to,value);
        return true;
    }
    function redeem(bytes20 recipient) external {
        require(phase==Phase.Backed && recipient!=0 && balanceOf[msg.sender]==LOT);
        allowance[msg.sender][address(loan)]=0;
        balanceOf[msg.sender]=0;
        totalSupply=0;
        destination=recipient;
        phase=Phase.Redeeming;
        emit Transfer(msg.sender,address(0),LOT);
        emit Redemption(msg.sender,recipient,PAYOUT);
    }
    function confirmPayout(bytes32 txid) external {
        require(phase==Phase.Redeeming && txid!=0 && txid!=depositId);
        if(!attest(keccak256(abi.encode(phase,txid,destination)))) return;
        phase=Phase.Paid;
        payoutId=txid;
        emit Paid(txid);
    }
    function reserves() external view returns(uint256 attested,uint256 circulating,uint256 pending) {
        return (phase==Phase.Backed || phase==Phase.Redeeming ? LOT : 0,totalSupply,phase==Phase.Redeeming ? LOT : 0);
    }
}
